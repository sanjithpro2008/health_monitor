// RuralCare - ESP32 node: vitals + live ECG posted straight to Supabase.
// Tables: public.vitals (temperature, lead-off, status) and public.ecg_stream (ECG sample batches).
// Prototype only. Not a medical device. Limits below are demo placeholders.
//
// Libraries: ArduinoJson 7.x, Adafruit SSD1306, Adafruit GFX, OneWire, DallasTemperature
// Board: ESP32 Dev Module. Wi-Fi and keys are in secrets.h (same folder, git-ignored).

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <OneWire.h>
#include <DallasTemperature.h>

#include "secrets.h"

// ---------------- WIFI / SUPABASE ----------------
const char* WIFI_SSID     = WIFI_SSID_VALUE;
const char* WIFI_PASSWORD = WIFI_PASSWORD_VALUE;
const char* SUPABASE_URL  = SUPABASE_URL_VALUE;
const char* SUPABASE_KEY  = SUPABASE_KEY_VALUE;

// ---------------- OLED ----------------
#define SCREEN_WIDTH 128
#define SCREEN_HEIGHT 64
#define OLED_RESET -1
Adafruit_SSD1306 display(SCREEN_WIDTH, SCREEN_HEIGHT, &Wire, OLED_RESET);

// ---------------- PINS ----------------
const int ECG_OUTPUT_PIN = 34;   // ADC1, safe to use with Wi-Fi
const int ECG_LO_PLUS    = 32;
const int ECG_LO_MINUS   = 33;
const int TEMP_DATA_PIN  = 4;
const int BUZZER_PIN     = 26;
const int BUTTON_PIN     = 27;
const int LED_PIN        = 25;

// ---------------- LIMITS (demo placeholders, a clinician must confirm) ----------------
const float TEMP_LOW_LIMIT   = 35.0;
const float TEMP_HIGH_LIMIT  = 38.0;
const int ECG_RAW_LOW_LIMIT  = 1000;
const int ECG_RAW_HIGH_LIMIT = 3000;

// ---------------- IDS ----------------
const char* PATIENT_ID = "PATIENT001";
const char* DEVICE_ID  = "RURALCARE_ESP32_01";

// ---------------- ECG STREAMING ----------------
#define ECG_RATE_HZ 100          // samples per second
#define ECG_BATCH   200          // samples per upload (= 2 s)
volatile uint16_t ecgBuf[2][ECG_BATCH];
volatile bool ecgBufLeadOff[2];
volatile int ecgReadyBuf = -1;   // -1 = nothing waiting, else index of the buffer to upload
volatile int lastEcgValue = 0;
volatile uint32_t ecgDropped = 0;
uint32_t ecgSeq = 0;

// ---------------- SENSORS ----------------
OneWire oneWire(TEMP_DATA_PIN);
DallasTemperature sensors(&oneWire);

// ---------------- STATE ----------------
bool patientPermitted = false;
unsigned long lastSensorUpdate = 0;
const unsigned long sensorInterval = 2000;

unsigned long lastButtonChange = 0;
bool previousButtonReading = HIGH;
bool stableButtonState = HIGH;

String temperatureStatus = "UNKNOWN";
String ecgStatus = "UNKNOWN";
int lastVitalsCode = 0;
int lastEcgCode = 0;

unsigned long lastWifiAttempt = 0;
const unsigned long wifiRetryInterval = 10000;

// One shared TLS connection (kept alive) so each upload does not pay a new handshake.
WiFiClientSecure secureClient;
HTTPClient http;

// ---------------- WIFI ----------------
void connectWiFi() {
  if (WiFi.status() == WL_CONNECTED) return;

  Serial.print("Connecting to WiFi: ");
  Serial.println(WIFI_SSID);

  WiFi.disconnect(true, true);
  delay(500);
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  lastWifiAttempt = millis();

  int attempts = 0;
  while (WiFi.status() != WL_CONNECTED && attempts < 30) {
    delay(500);
    Serial.print(".");
    attempts++;
  }

  if (WiFi.status() == WL_CONNECTED) {
    Serial.println("\nWiFi connected");
    Serial.print("IP: ");
    Serial.println(WiFi.localIP());
  } else {
    Serial.print("\nWiFi connection failed, status code: ");
    Serial.println(WiFi.status());   // 1 = network not found (wrong name or 5 GHz), 4 = wrong password
  }
}

void maintainWiFi() {
  if (WiFi.status() == WL_CONNECTED) return;
  if (millis() - lastWifiAttempt < wifiRetryInterval) return;
  lastWifiAttempt = millis();
  Serial.println("WiFi lost, retrying...");
  WiFi.disconnect();
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
}

// ---------------- STATUS ----------------
String getTemperatureStatus(float t) {
  if (t == DEVICE_DISCONNECTED_C) return "SENSOR ERROR";
  if (t < TEMP_LOW_LIMIT) return "LOW";
  if (t >= TEMP_HIGH_LIMIT) return "HIGH";
  return "NORMAL";
}

String getECGStatus(int ecgValue, bool leadOff) {
  if (leadOff) return "LEAD OFF";
  if (ecgValue < ECG_RAW_LOW_LIMIT || ecgValue > ECG_RAW_HIGH_LIMIT) return "CHECK SIGNAL";
  return "SIGNAL IN RANGE";
}

// ---------------- SUPABASE ----------------
// Returns the HTTP status (201 = row created) or a negative error code.
int postJson(const char* table, const String& body) {
  if (WiFi.status() != WL_CONNECTED) return -1;

  String url = String(SUPABASE_URL) + "/rest/v1/" + table;
  if (!http.begin(secureClient, url)) return -2;

  http.setReuse(true);
  http.setTimeout(6000);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("apikey", SUPABASE_KEY);
  http.addHeader("Authorization", String("Bearer ") + SUPABASE_KEY);
  http.addHeader("Prefer", "return=minimal");

  int code = http.POST(body);
  if (code < 200 || code >= 300) {
    Serial.print("Supabase error on ");
    Serial.print(table);
    Serial.print(": ");
    Serial.println(code);
    if (code > 0) Serial.println(http.getString());
  }
  http.end();
  if (code < 0) secureClient.stop();   // drop a dead connection so the next upload reconnects
  return code;
}

void sendVitals(float temperature, int ecgValue, bool leadOff,
                const String& tempStatus, const String& currentECGStatus) {
  JsonDocument doc;
  doc["patient_id"] = PATIENT_ID;
  doc["device_id"] = DEVICE_ID;
  if (temperature == DEVICE_DISCONNECTED_C) doc["temperature_c"] = nullptr;   // never store -127 as a reading
  else doc["temperature_c"] = temperature;
  doc["ecg_raw"] = ecgValue;
  doc["lead_off"] = leadOff;
  doc["temperature_status"] = tempStatus;
  doc["ecg_status"] = currentECGStatus;
  doc["patient_permitted"] = patientPermitted;

  String json;
  serializeJson(doc, json);
  lastVitalsCode = postJson("vitals", json);
  Serial.print("vitals HTTP: ");
  Serial.println(lastVitalsCode);
}

void sendEcgBatch() {
  int b = ecgReadyBuf;
  if (b < 0) return;

  if (WiFi.status() == WL_CONNECTED) {
    JsonDocument doc;
    doc["device_id"] = DEVICE_ID;
    doc["patient_id"] = PATIENT_ID;
    doc["sample_rate"] = ECG_RATE_HZ;
    doc["sequence"] = ecgSeq++;
    doc["lead_off"] = (bool)ecgBufLeadOff[b];
    JsonArray arr = doc["samples"].to<JsonArray>();
    for (int i = 0; i < ECG_BATCH; i++) arr.add((int)ecgBuf[b][i]);

    String json;
    serializeJson(doc, json);
    lastEcgCode = postJson("ecg_stream", json);
    Serial.print("ecg HTTP: ");
    Serial.print(lastEcgCode);
    Serial.print("  dropped batches: ");
    Serial.println((unsigned long)ecgDropped);
  } else {
    lastEcgCode = -1;
  }
  ecgReadyBuf = -1;   // release the buffer even if the upload failed, so sampling never stalls
}

// ---------------- ECG SAMPLER (runs on its own core, independent of Wi-Fi uploads) ----------------
void ecgSamplerTask(void* arg) {
  int cur = 0;
  int n = 0;
  bool anyLeadOff = false;
  TickType_t last = xTaskGetTickCount();
  const TickType_t period = pdMS_TO_TICKS(1000 / ECG_RATE_HZ);

  for (;;) {
    int v = analogRead(ECG_OUTPUT_PIN);
    lastEcgValue = v;
    ecgBuf[cur][n++] = (uint16_t)v;
    if (digitalRead(ECG_LO_PLUS) == HIGH || digitalRead(ECG_LO_MINUS) == HIGH) anyLeadOff = true;

    if (n >= ECG_BATCH) {
      ecgBufLeadOff[cur] = anyLeadOff;
      if (ecgReadyBuf == -1) {
        ecgReadyBuf = cur;     // hand this buffer to the uploader
        cur = 1 - cur;         // keep sampling into the other one
      } else {
        ecgDropped = ecgDropped + 1;   // uploader still busy: drop this batch, reuse the buffer
      }
      n = 0;
      anyLeadOff = false;
    }
    vTaskDelayUntil(&last, period);
  }
}

// ---------------- SETUP ----------------
void setup() {
  Serial.begin(115200);

  pinMode(ECG_OUTPUT_PIN, INPUT);
  pinMode(ECG_LO_PLUS, INPUT);
  pinMode(ECG_LO_MINUS, INPUT);
  pinMode(BUZZER_PIN, OUTPUT);
  pinMode(LED_PIN, OUTPUT);
  pinMode(BUTTON_PIN, INPUT_PULLUP);
  digitalWrite(BUZZER_PIN, LOW);
  digitalWrite(LED_PIN, LOW);

  Wire.begin(21, 22);
  if (!display.begin(SSD1306_SWITCHCAPVCC, 0x3C)) {
    Serial.println("OLED initialization failed!");
    while (true) delay(100);
  }

  display.clearDisplay();
  display.setTextSize(1);
  display.setTextColor(SSD1306_WHITE);
  display.setCursor(0, 0);
  display.println("RuralCare");
  display.println("Connecting WiFi...");
  display.display();

  sensors.begin();
  secureClient.setInsecure();   // hackathon shortcut: no certificate check. Use a root CA for real deployments.
  connectWiFi();

  xTaskCreatePinnedToCore(ecgSamplerTask, "ecgSampler", 4096, NULL, 2, NULL, 0);
  delay(500);
}

// ---------------- LOOP ----------------
void loop() {
  maintainWiFi();

  // -------- button (debounced toggle) --------
  bool buttonReading = digitalRead(BUTTON_PIN);
  if (buttonReading != previousButtonReading) lastButtonChange = millis();
  if ((millis() - lastButtonChange) > 50 && buttonReading != stableButtonState) {
    stableButtonState = buttonReading;
    if (stableButtonState == LOW) {
      patientPermitted = !patientPermitted;
      digitalWrite(LED_PIN, patientPermitted ? HIGH : LOW);
    }
  }
  previousButtonReading = buttonReading;

  // -------- periodic vitals --------
  if (millis() - lastSensorUpdate >= sensorInterval) {
    lastSensorUpdate = millis();

    sensors.requestTemperatures();
    float temperatureC = sensors.getTempCByIndex(0);

    bool leadOffDetected = (digitalRead(ECG_LO_PLUS) == HIGH || digitalRead(ECG_LO_MINUS) == HIGH);
    int ecgValue = lastEcgValue;   // latest sample from the sampler task

    temperatureStatus = getTemperatureStatus(temperatureC);
    ecgStatus = getECGStatus(ecgValue, leadOffDetected);

    bool warning = leadOffDetected
                   || temperatureStatus == "LOW" || temperatureStatus == "HIGH"
                   || temperatureStatus == "SENSOR ERROR"
                   || ecgStatus == "CHECK SIGNAL";

    digitalWrite(BUZZER_PIN, warning ? HIGH : LOW);   // swap if your buzzer is active-low

    Serial.println("\n----- READING -----");
    Serial.print("Temp: ");       Serial.println(temperatureC);
    Serial.print("ECG raw: ");    Serial.println(ecgValue);
    Serial.print("ECG status: "); Serial.println(ecgStatus);
    Serial.print("Lead off: ");   Serial.println(leadOffDetected);
    Serial.print("Alert: ");      Serial.println(warning ? "ON" : "OFF");

    // -------- OLED --------
    display.clearDisplay();
    display.setCursor(0, 0);
    display.println("RuralCare Monitoring");
    display.println("--------------------");
    display.print("Temp: ");
    if (temperatureC == DEVICE_DISCONNECTED_C) {
      display.println("ERROR");
    } else {
      display.print(temperatureC, 1);
      display.print(" C ");
      display.println(temperatureStatus);
    }
    display.print("ECG Raw: "); display.println(ecgValue);
    display.print("ECG: ");     display.println(ecgStatus);
    display.print("Cabin: ");   display.println(patientPermitted ? "PERMITTED" : "WAIT");
    display.print("Al:");       display.print(warning ? "CK" : "NO");
    display.print(" W:");       display.print(WiFi.status() == WL_CONNECTED ? "OK" : "NO");
    display.print(" V:");       display.print(lastVitalsCode == 201 ? "OK" : "ER");
    display.print(" E:");       display.println(lastEcgCode == 201 ? "OK" : "ER");
    display.display();

    sendVitals(temperatureC, ecgValue, leadOffDetected, temperatureStatus, ecgStatus);
  }

  // -------- ECG batch upload (whenever the sampler has a full batch ready) --------
  if (ecgReadyBuf != -1) sendEcgBatch();
}
