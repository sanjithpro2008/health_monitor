// RuralCare - ESP32 vitals node that posts straight to Supabase (table "vitals").
// Prototype only. Not a medical device. Limits below are demo placeholders.
//
// Libraries: ArduinoJson 7.x, Adafruit SSD1306, Adafruit GFX, OneWire, DallasTemperature
// Board: ESP32 Dev Module
// Setup: copy secrets.h.example to secrets.h and fill it in.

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
const char* TABLE_NAME    = "vitals";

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
const float TEMP_LOW_LIMIT  = 35.0;
const float TEMP_HIGH_LIMIT = 38.0;
const int ECG_RAW_LOW_LIMIT  = 1000;
const int ECG_RAW_HIGH_LIMIT = 3000;

// ---------------- IDS ----------------
const char* PATIENT_ID = "PATIENT001";
const char* DEVICE_ID  = "RURALCARE_ESP32_01";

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
int lastHttpCode = 0;

// ---------------- WIFI ----------------
void connectWiFi() {
  if (WiFi.status() == WL_CONNECTED) return;

  Serial.println("Connecting to WiFi...");
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  int attempts = 0;
  while (WiFi.status() != WL_CONNECTED && attempts < 20) {
    delay(500);
    Serial.print(".");
    attempts++;
  }
  if (WiFi.status() == WL_CONNECTED) {
    Serial.println("\nWiFi connected");
  } else {
    Serial.println("\nWiFi connection failed");
  }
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
void sendToSupabase(float temperature, int ecgValue, bool leadOff,
                    const String& tempStatus, const String& currentECGStatus) {
  if (WiFi.status() != WL_CONNECTED) {
    lastHttpCode = -1;
    return;
  }

  WiFiClientSecure client;
  client.setInsecure();  // hackathon shortcut: skips certificate check. Use a root CA for real deployments.
  HTTPClient http;
  http.setTimeout(5000);

  String url = String(SUPABASE_URL) + "/rest/v1/" + TABLE_NAME;
  if (!http.begin(client, url)) {
    lastHttpCode = -2;
    return;
  }

  http.addHeader("Content-Type", "application/json");
  http.addHeader("apikey", SUPABASE_KEY);
  http.addHeader("Authorization", String("Bearer ") + SUPABASE_KEY);
  http.addHeader("Prefer", "return=minimal");

  JsonDocument doc;
  doc["patient_id"] = PATIENT_ID;
  doc["device_id"] = DEVICE_ID;
  if (temperature == DEVICE_DISCONNECTED_C) {
    doc["temperature_c"] = nullptr;  // never store -127 as a real reading
  } else {
    doc["temperature_c"] = temperature;
  }
  doc["ecg_raw"] = ecgValue;
  doc["lead_off"] = leadOff;
  doc["temperature_status"] = tempStatus;
  doc["ecg_status"] = currentECGStatus;
  doc["patient_permitted"] = patientPermitted;

  String jsonData;
  serializeJson(doc, jsonData);

  lastHttpCode = http.POST(jsonData);
  Serial.print("Supabase HTTP: ");
  Serial.println(lastHttpCode);  // 201 = row created
  if (lastHttpCode < 200 || lastHttpCode >= 300) {
    Serial.println(http.getString());  // error body from Supabase
  }
  http.end();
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
  display.println("Initializing...");
  display.display();

  sensors.begin();
  connectWiFi();
  delay(1000);
}

// ---------------- LOOP ----------------
void loop() {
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

  // -------- periodic readings --------
  if (millis() - lastSensorUpdate >= sensorInterval) {
    lastSensorUpdate = millis();

    sensors.requestTemperatures();
    float temperatureC = sensors.getTempCByIndex(0);

    bool leadOffDetected = (digitalRead(ECG_LO_PLUS) == HIGH || digitalRead(ECG_LO_MINUS) == HIGH);
    int ecgValue = analogRead(ECG_OUTPUT_PIN);

    temperatureStatus = getTemperatureStatus(temperatureC);
    ecgStatus = getECGStatus(ecgValue, leadOffDetected);

    bool warning = leadOffDetected
                   || temperatureStatus == "LOW" || temperatureStatus == "HIGH"
                   || temperatureStatus == "SENSOR ERROR"
                   || ecgStatus == "CHECK SIGNAL";

    digitalWrite(BUZZER_PIN, warning ? HIGH : LOW);  // flip to LOW/HIGH if your buzzer is active-low

    Serial.println("\n----- READING -----");
    Serial.print("Temp: "); Serial.println(temperatureC);
    Serial.print("ECG raw: "); Serial.println(ecgValue);
    Serial.print("ECG status: "); Serial.println(ecgStatus);
    Serial.print("Lead off: "); Serial.println(leadOffDetected);
    Serial.print("Alert: "); Serial.println(warning ? "ON" : "OFF");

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
    display.print("ECG: "); display.println(ecgStatus);
    display.print("Cabin: "); display.println(patientPermitted ? "PERMITTED" : "WAIT");
    display.print("Alert: "); display.print(warning ? "CHECK" : "NONE");
    display.print(" DB:"); display.println(lastHttpCode == 201 ? "OK" : "ERR");
    display.display();

    // -------- upload --------
    connectWiFi();
    sendToSupabase(temperatureC, ecgValue, leadOffDetected, temperatureStatus, ecgStatus);
  }
}
