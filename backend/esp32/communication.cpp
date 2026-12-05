#include "communication.h"

#include <ArduinoJson.h>  // version 7.x
#include <HTTPClient.h>
#include <WiFi.h>

namespace {

QueueHandle_t telemetryQ = nullptr;
QueueHandle_t ecgQ = nullptr;
QueueHandle_t buttonQ = nullptr;

volatile bool wifiUp = false;
volatile bool backendUp = false;
volatile int lastRssi = 0;
volatile uint32_t ecgDroppedCount = 0;
uint32_t bootId = 0;  // random per power-up, so reading IDs stay unique across reboots

char messageBuf[24] = "";
volatile bool messageNew = false;
portMUX_TYPE messageMux = portMUX_INITIALIZER_UNLOCKED;

const char* const ACTION_NAMES[] = {"generate_token", "next_patient", "acknowledge"};

void setMessage(const char* text) {
  portENTER_CRITICAL(&messageMux);
  strncpy(messageBuf, text, sizeof(messageBuf) - 1);
  messageBuf[sizeof(messageBuf) - 1] = '\0';
  messageNew = true;
  portEXIT_CRITICAL(&messageMux);
}

// The backend address comes from config.h only.
String urlFor(const char* path) {
  return String("http://") + BACKEND_HOST + ":" + String(BACKEND_PORT) + path;
}

void addCommon(JsonDocument& doc) {
  doc["deviceId"] = DEVICE_ID;
  if (strlen(PATIENT_ID) > 0) doc["patientId"] = PATIENT_ID;
}

/** Invalid readings are sent as null with the *Valid flag false - never as numbers. */
String buildTelemetry(const Vitals& v) {
  JsonDocument doc;
  addCommon(doc);
  // Same snapshot retried = same ID, so the backend can ignore the duplicate.
  doc["clientReadingId"] = String(bootId, HEX) + "-" + String(v.capturedAtMs);
  if (v.heartRateValid) doc["heartRate"] = (int)lroundf(v.heartRate);
  else doc["heartRate"] = nullptr;
  if (v.spo2Valid) doc["spo2"] = (int)lroundf(v.spo2);
  else doc["spo2"] = nullptr;
  if (v.temperatureValid) doc["temperature"] = roundf(v.temperature * 100.0f) / 100.0f;
  else doc["temperature"] = nullptr;
  doc["heartRateValid"] = v.heartRateValid;
  doc["spo2Valid"] = v.spo2Valid;
  doc["temperatureValid"] = v.temperatureValid;
  doc["fingerPresent"] = v.fingerPresent;
  doc["leadOffPlus"] = v.leadOffPlus;
  doc["leadOffMinus"] = v.leadOffMinus;
  doc["wifiSsid"] = WiFi.SSID();
  doc["rssi"] = (int)lastRssi;
  doc["firmware"] = FIRMWARE_VERSION;
  JsonObject sensors = doc["sensors"].to<JsonObject>();
  sensors["max30102"] = sensorStateName(v.max30102);
  sensors["ad8232"] = sensorStateName(v.ad8232);
  sensors["ds18b20"] = sensorStateName(v.ds18b20);
  // The ESP32 has no real-time clock: the backend derives the reading's age from these two values.
  doc["capturedAtMs"] = v.capturedAtMs;
  doc["sentAtMs"] = millis();
  String out;
  serializeJson(doc, out);
  return out;
}

String buildEcg(const EcgBatch& b) {
  JsonDocument doc;
  addCommon(doc);
  doc["sampleRate"] = ECG_SAMPLE_RATE_HZ;
  doc["sequence"] = b.sequence;
  doc["leadOff"] = b.leadOffPlus || b.leadOffMinus;
  doc["leadOffPlus"] = b.leadOffPlus;
  doc["leadOffMinus"] = b.leadOffMinus;
  doc["capturedAtMs"] = b.capturedAtMs;
  doc["sentAtMs"] = millis();
  JsonArray samples = doc["samples"].to<JsonArray>();
  for (uint16_t i = 0; i < b.count; i++) samples.add(b.samples[i]);
  String out;
  serializeJson(doc, out);
  return out;
}

/** Returns the HTTP status code, or a negative HTTPClient error when the backend is unreachable. */
int postJson(HTTPClient& http, const char* path, const String& body, String* response) {
  http.begin(urlFor(path));
  http.addHeader("Content-Type", "application/json");
  if (strlen(API_KEY) > 0) http.addHeader("x-api-key", API_KEY);
  const int code = http.POST(body);
  if (response && code > 0) *response = http.getString();
  http.end();  // with setReuse(true) the TCP connection stays open for the next request
  return code;
}

void handleButton(uint8_t action, HTTPClient& http) {
  if (action > BTN_ACKNOWLEDGE) return;
  JsonDocument doc;
  doc["deviceId"] = DEVICE_ID;
  doc["action"] = ACTION_NAMES[action];
  String body, resp;
  serializeJson(doc, body);

  const int code = postJson(http, "/api/device/button", body, &resp);
  if (code >= 200 && code < 300) {
    backendUp = true;
    JsonDocument reply;
    if (!deserializeJson(reply, resp)) setMessage(reply["message"] | "Done");
    else setMessage("Done");
  } else if (code > 0) {
    backendUp = true;
    setMessage("Server rejected");
  } else {
    backendUp = false;
    setMessage("Backend offline");
  }
}

void commTask(void*) {
  HTTPClient telHttp, ecgHttp, btnHttp;
  for (HTTPClient* h : {&telHttp, &ecgHttp, &btnHttp}) {
    h->setReuse(true);
    h->setConnectTimeout(HTTP_TIMEOUT_MS);
    h->setTimeout(HTTP_TIMEOUT_MS);
  }

  uint32_t lastWifiTry = millis();
  uint32_t retryAt = 0;
  bool prevBackend = false;

  for (;;) {
    const uint32_t now = millis();

    if (WiFi.status() != WL_CONNECTED) {
      wifiUp = false;
      backendUp = false;
      if (now - lastWifiTry >= WIFI_RETRY_MS) {  // reconnect without ever blocking the sensors
        lastWifiTry = now;
        Serial.println("[wifi] connecting...");
        WiFi.disconnect();
        WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
      }
      vTaskDelay(pdMS_TO_TICKS(100));
      continue;
    }
    wifiUp = true;
    lastRssi = WiFi.RSSI();

    uint8_t action;
    if (xQueueReceive(buttonQ, &action, 0) == pdTRUE) handleButton(action, btnHttp);

    if (now < retryAt) {  // backend recently failed: wait, data stays queued (bounded)
      vTaskDelay(pdMS_TO_TICKS(20));
      continue;
    }

    bool failed = false, sent = false;

    Vitals vitals;
    if (xQueuePeek(telemetryQ, &vitals, 0) == pdTRUE) {
      const int code = postJson(telHttp, "/api/device/telemetry", buildTelemetry(vitals), nullptr);
      if (code > 0 && code < 500) {  // 2xx ok; 4xx = bad packet, drop it (retrying cannot help)
        xQueueReceive(telemetryQ, &vitals, 0);
        backendUp = true;
        sent = true;
        if (code >= 400) Serial.printf("[net] telemetry rejected: HTTP %d\n", code);
      } else {
        failed = true;
        backendUp = false;
      }
    }

    // After an outage several batches may be waiting: drain a few per iteration.
    for (int i = 0; i < 4 && !failed; i++) {
      EcgBatch batch;
      if (xQueuePeek(ecgQ, &batch, 0) != pdTRUE) break;
      const int code = postJson(ecgHttp, "/api/device/ecg", buildEcg(batch), nullptr);
      if (code > 0 && code < 500) {
        xQueueReceive(ecgQ, &batch, 0);
        backendUp = true;
        sent = true;
        if (code >= 400) Serial.printf("[net] ecg rejected: HTTP %d\n", code);
      } else {
        failed = true;
        backendUp = false;
      }
    }

    if (failed) retryAt = millis() + BACKEND_RETRY_MS;
    else if (!sent) vTaskDelay(pdMS_TO_TICKS(10));

    if (backendUp != prevBackend) {
      prevBackend = backendUp;
      Serial.println(backendUp ? "[net] backend reachable" : "[net] backend NOT reachable (check BACKEND_HOST / firewall)");
    }
  }
}

template <typename T>
void pushDropOldest(QueueHandle_t q, const T& item, volatile uint32_t* dropCounter) {
  if (xQueueSend(q, &item, 0) != pdTRUE) {
    T discard;
    xQueueReceive(q, &discard, 0);  // make room by dropping the oldest entry
    if (dropCounter) (*dropCounter)++;
    xQueueSend(q, &item, 0);
  }
}

}  // namespace

namespace Comm {

void begin() {
  bootId = esp_random();
  telemetryQ = xQueueCreate(TELEMETRY_QUEUE_LEN, sizeof(Vitals));
  ecgQ = xQueueCreate(ECG_QUEUE_LEN, sizeof(EcgBatch));
  buttonQ = xQueueCreate(4, sizeof(uint8_t));

  WiFi.mode(WIFI_STA);
  WiFi.persistent(false);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  Serial.printf("[wifi] connecting to \"%s\", backend http://%s:%d\n", WIFI_SSID, BACKEND_HOST, BACKEND_PORT);

  xTaskCreatePinnedToCore(commTask, "comm", 12288, nullptr, 2, nullptr, 0);
}

void enqueueTelemetry(const Vitals& vitals) { pushDropOldest(telemetryQ, vitals, nullptr); }
void enqueueEcg(const EcgBatch& batch) { pushDropOldest(ecgQ, batch, &ecgDroppedCount); }

void requestButton(ButtonAction action) {
  const uint8_t a = (uint8_t)action;
  xQueueSend(buttonQ, &a, 0);
}

bool wifiConnected() { return wifiUp; }
bool backendReachable() { return backendUp; }
int rssi() { return lastRssi; }
String ipAddress() { return WiFi.localIP().toString(); }
uint8_t ecgPending() { return ecgQ ? (uint8_t)uxQueueMessagesWaiting(ecgQ) : 0; }
uint32_t ecgDropped() { return ecgDroppedCount; }

bool takeMessage(char* out, size_t len) {
  bool fresh = false;
  portENTER_CRITICAL(&messageMux);
  if (messageNew) {
    strncpy(out, messageBuf, len - 1);
    out[len - 1] = '\0';
    messageNew = false;
    fresh = true;
  }
  portEXIT_CRITICAL(&messageMux);
  return fresh;
}

}  // namespace Comm
