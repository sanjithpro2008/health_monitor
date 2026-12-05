/*
 * RuralCare ESP32 firmware (PROTOTYPE - not a medical device, no diagnosis)
 *
 * Sensors : MAX30102 (HR + estimated SpO2), DS18B20 (contact temperature), AD8232 (raw ECG)
 * Output  : 0.96" OLED, red/green LEDs, buzzer
 * Input   : 3 buttons (generate token / next patient / acknowledge ambulance)
 * Network : Wi-Fi + HTTP POST to the RuralCare backend (see config.h)
 *
 * Libraries (Library Manager): Adafruit SSD1306, Adafruit GFX, ArduinoJson 7.x, OneWire,
 *   DallasTemperature, "SparkFun MAX3010x Pulse and Proximity Sensor Library".
 * Board: "ESP32 Dev Module".
 *
 * SAFETY: use battery power while ECG electrodes are on a person. Never connect a person wearing
 * electrodes to a USB- or mains-connected computer through this non-isolated prototype.
 */
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <Wire.h>

#include "communication.h"
#include "config.h"
#include "sensor_manager.h"

Adafruit_SSD1306 oled(OLED_WIDTH, OLED_HEIGHT, &Wire, -1);
bool oledOk = false;

/* ------------------------------ buttons ------------------------------ */
struct Button {
  uint8_t pin;
  ButtonAction action;
  bool stable;      // debounced level (HIGH = released with INPUT_PULLUP)
  bool lastRead;
  uint32_t changedAt;
};
Button buttons[] = {
    {PIN_BTN_TOKEN, BTN_GENERATE_TOKEN, true, true, 0},
    {PIN_BTN_NEXT, BTN_NEXT_PATIENT, true, true, 0},
    {PIN_BTN_ACK, BTN_ACKNOWLEDGE, true, true, 0},
};

/* --------------------------- state / helpers -------------------------- */
uint32_t buzzUntil = 0;
char banner[24] = "";
uint32_t bannerUntil = 0;
Vitals latest;
uint32_t lastTelemetryMs = 0, lastUiMs = 0, lastSerialMs = 0;

void beep(uint16_t ms) {
  digitalWrite(PIN_BUZZER, HIGH);
  buzzUntil = millis() + ms;
}

void showBanner(const char* text) {
  strncpy(banner, text, sizeof(banner) - 1);
  banner[sizeof(banner) - 1] = '\0';
  bannerUntil = millis() + 3000;
}

void handleButtons() {
  const uint32_t now = millis();
  for (Button& b : buttons) {
    const bool reading = digitalRead(b.pin);
    if (reading != b.lastRead) {
      b.lastRead = reading;
      b.changedAt = now;
    }
    if ((now - b.changedAt) > 30 && reading != b.stable) {
      b.stable = reading;
      if (!b.stable) {  // pressed (pulled to GND)
        Comm::requestButton(b.action);
        showBanner("Sending...");
        beep(60);
      }
    }
  }
}

void updateOutputs() {
  const uint32_t now = millis();
  if (buzzUntil && (int32_t)(now - buzzUntil) >= 0) {
    digitalWrite(PIN_BUZZER, LOW);
    buzzUntil = 0;
  }

  char msg[24];
  if (Comm::takeMessage(msg, sizeof(msg))) {  // answer from the backend to a button press
    showBanner(msg);
    beep(120);
  }

  const bool netOk = Comm::wifiConnected() && Comm::backendReachable();
  const bool sensorError = latest.max30102 == SENSOR_ERROR || latest.ds18b20 == SENSOR_ERROR;
  const bool leadOff = latest.leadOffPlus || latest.leadOffMinus;
  const bool blink = (now / 500) % 2 == 0;

  digitalWrite(PIN_LED_GREEN, netOk ? HIGH : LOW);                                   // green: Wi-Fi + backend OK
  digitalWrite(PIN_LED_RED, (!netOk || sensorError || (leadOff && blink)) ? HIGH : LOW);  // red: attention
}

void drawUi() {
  if (!oledOk) return;
  char line[32];
  oled.clearDisplay();
  oled.setTextSize(1);
  oled.setTextColor(SSD1306_WHITE);

  oled.setCursor(0, 0);
  snprintf(line, sizeof(line), "RC W:%s B:%s %ddB", Comm::wifiConnected() ? "ok" : "--", Comm::backendReachable() ? "ok" : "--",
           Comm::wifiConnected() ? Comm::rssi() : 0);
  oled.print(line);

  oled.setCursor(0, 10);
  if (latest.heartRateValid) snprintf(line, sizeof(line), "HR   %d bpm", (int)lroundf(latest.heartRate));
  else snprintf(line, sizeof(line), latest.fingerPresent ? "HR   measuring..." : "HR   place finger");
  oled.print(line);

  oled.setCursor(0, 18);
  if (latest.spo2Valid) snprintf(line, sizeof(line), "SpO2 %d %% (est.)", (int)lroundf(latest.spo2));
  else snprintf(line, sizeof(line), "SpO2 --");
  oled.print(line);

  oled.setCursor(0, 26);
  if (latest.temperatureValid) snprintf(line, sizeof(line), "Temp %.1f C", latest.temperature);
  else snprintf(line, sizeof(line), latest.ds18b20 == SENSOR_ERROR ? "Temp sensor error" : "Temp --");
  oled.print(line);

  oled.setCursor(0, 34);
  snprintf(line, sizeof(line), "ECG  %s", (latest.leadOffPlus || latest.leadOffMinus) ? "LEADS OFF" : "electrodes ok");
  oled.print(line);

  oled.setCursor(0, 44);
  snprintf(line, sizeof(line), "MAX:%.1s DS:%.1s AD:%.1s q:%u", sensorStateName(latest.max30102), sensorStateName(latest.ds18b20),
           sensorStateName(latest.ad8232), Comm::ecgPending());
  oled.print(line);

  oled.setCursor(0, 54);
  if (millis() < bannerUntil) oled.print(banner);
  else oled.print("Prototype-not diagnostic");

  oled.display();
}

void setup() {
  Serial.begin(115200);
  delay(200);
  Serial.println("\nRuralCare ESP32 " FIRMWARE_VERSION " (prototype, not a medical device)");

  for (Button& b : buttons) pinMode(b.pin, INPUT_PULLUP);
  pinMode(PIN_BUZZER, OUTPUT);
  pinMode(PIN_LED_RED, OUTPUT);
  pinMode(PIN_LED_GREEN, OUTPUT);
  digitalWrite(PIN_BUZZER, LOW);

  Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL);
  Wire.setClock(400000);
  oledOk = oled.begin(SSD1306_SWITCHCAPVCC, OLED_ADDRESS);
  if (oledOk) {
    oled.clearDisplay();
    oled.setTextSize(1);
    oled.setTextColor(SSD1306_WHITE);
    oled.setCursor(0, 0);
    oled.println("RuralCare");
    oled.println("Starting...");
    oled.display();
  } else {
    Serial.println("[oled] not found at configured address (check SDA/SCL, OLED_ADDRESS)");
  }

  Sensors::onEcgBatch(Comm::enqueueEcg);  // sampler task -> network queue
  Comm::begin();                          // queues must exist before the sampler starts
  const bool allSensors = Sensors::begin();
  Serial.println(allSensors ? "[sensors] all sensors found" : "[sensors] some sensors missing - see messages above");

  digitalWrite(PIN_LED_RED, HIGH);
  digitalWrite(PIN_LED_GREEN, HIGH);
  beep(80);
  lastTelemetryMs = millis();
}

void loop() {
  Sensors::poll();  // non-blocking: MAX30102 FIFO + DS18B20 state machine
  handleButtons();

  const uint32_t now = millis();
  if (now - lastTelemetryMs >= TELEMETRY_INTERVAL_MS) {
    lastTelemetryMs = now;
    latest = Sensors::snapshot();
    Comm::enqueueTelemetry(latest);
  }

  updateOutputs();

  if (now - lastUiMs >= 500) {
    lastUiMs = now;
    drawUi();
  }

  if (now - lastSerialMs >= 5000) {
    lastSerialMs = now;
    Serial.printf("[status] wifi=%d backend=%d ip=%s hr=%s spo2=%s temp=%s ecgQ=%u dropped=%lu\n", Comm::wifiConnected(),
                  Comm::backendReachable(), Comm::ipAddress().c_str(), latest.heartRateValid ? "ok" : "-",
                  latest.spo2Valid ? "ok" : "-", latest.temperatureValid ? "ok" : "-", Comm::ecgPending(),
                  (unsigned long)Comm::ecgDropped());
  }

  delay(2);  // lets the idle task run; sensor sampling is not affected (own task)
}
