#include "sensor_manager.h"

#include <DallasTemperature.h>
#include <MAX30105.h>        // SparkFun MAX3010x library (supports MAX30102)
#include <OneWire.h>
#include <Wire.h>
#include <spo2_algorithm.h>  // SparkFun / Maxim reference algorithm

const char* sensorStateName(SensorState s) {
  switch (s) {
    case SENSOR_OK: return "ok";
    case SENSOR_WARNING: return "warning";
    case SENSOR_ERROR: return "error";
    default: return "unknown";
  }
}

namespace {

/* ---------------------------------------------------------------
 * MAX30102 - heart rate + ESTIMATED SpO2
 * 100-sample window (4 s at 25 sps), recomputed every 25 new samples.
 * Anything without a finger, or that the algorithm marks invalid / implausible,
 * is reported as invalid - never as a measurement.
 * --------------------------------------------------------------- */
MAX30105 particle;
bool maxFound = false;
uint32_t lastMaxRetryMs = 0;

constexpr int BUF_LEN = 100;
constexpr int STEP_LEN = 25;
uint32_t irBuf[BUF_LEN], redBuf[BUF_LEN];
uint32_t stageIr[STEP_LEN], stageRed[STEP_LEN];
int filled = 0, staged = 0;

bool fingerNow = false, hrOk = false, spo2Ok = false;
float hrValue = 0, spo2Value = 0;
uint32_t lastComputeMs = 0, lastSampleMs = 0;
constexpr uint32_t RESULT_FRESH_MS = 6000;

void startMax() {
  maxFound = particle.begin(Wire, I2C_SPEED_FAST);
  if (maxFound) {
    // brightness 60, average 4, red+IR mode, 100 Hz -> 25 sps after averaging, pulse width 411, ADC 4096
    particle.setup(60, 4, 2, 100, 411, 4096);
    lastSampleMs = millis();
    Serial.println("[sensors] MAX30102 ready");
  } else {
    Serial.println("[sensors] MAX30102 NOT found (check SDA=21 SCL=22, 3.3V)");
  }
}

void computeHrSpo2() {
  int32_t spo2v = 0, hrv = 0;
  int8_t spo2ok = 0, hrok = 0;
  maxim_heart_rate_and_oxygen_saturation(irBuf, BUF_LEN, redBuf, &spo2v, &spo2ok, &hrv, &hrok);
  hrOk = hrok && hrv >= 25 && hrv <= 250;
  spo2Ok = spo2ok && spo2v >= 70 && spo2v <= 100;
  if (hrOk) hrValue = (float)hrv;
  if (spo2Ok) spo2Value = (float)spo2v;
  lastComputeMs = millis();
}

void pollMax() {
  const uint32_t now = millis();
  if (!maxFound) {
    if (now - lastMaxRetryMs >= 5000) {
      lastMaxRetryMs = now;
      startMax();
    }
    return;
  }

  particle.check();  // pull new samples from the sensor FIFO
  while (particle.available()) {
    const uint32_t red = particle.getFIFORed();
    const uint32_t ir = particle.getFIFOIR();
    particle.nextSample();
    lastSampleMs = millis();

    fingerNow = ir >= FINGER_IR_THRESHOLD;
    if (!fingerNow) {  // no finger: throw the window away so old data is never mixed in
      filled = 0;
      staged = 0;
      hrOk = false;
      spo2Ok = false;
      continue;
    }

    if (filled < BUF_LEN) {
      irBuf[filled] = ir;
      redBuf[filled] = red;
      if (++filled == BUF_LEN) computeHrSpo2();
    } else {
      stageIr[staged] = ir;
      stageRed[staged] = red;
      if (++staged == STEP_LEN) {
        memmove(irBuf, irBuf + STEP_LEN, sizeof(uint32_t) * (BUF_LEN - STEP_LEN));
        memmove(redBuf, redBuf + STEP_LEN, sizeof(uint32_t) * (BUF_LEN - STEP_LEN));
        memcpy(irBuf + BUF_LEN - STEP_LEN, stageIr, sizeof(uint32_t) * STEP_LEN);
        memcpy(redBuf + BUF_LEN - STEP_LEN, stageRed, sizeof(uint32_t) * STEP_LEN);
        staged = 0;
        computeHrSpo2();
      }
    }
  }
}

/* ---------------------------------------------------------------
 * DS18B20 - contact temperature (asynchronous, never blocks)
 * -127 = sensor disconnected, 85.0 = power-on default (no real conversion).
 * Plausible skin/contact range 25-45 C; anything else is "not valid".
 * --------------------------------------------------------------- */
OneWire oneWire(PIN_DS18B20);
DallasTemperature dallas(&oneWire);
bool tempRequested = false, tempEverValid = false;
uint32_t tempReqMs = 0, tempLastReqMs = 0, tempValidMs = 0, lastDsRetryMs = 0;
float tempValue = 0;
SensorState dsState = SENSOR_UNKNOWN;
constexpr float TEMP_MIN_C = 25.0f, TEMP_MAX_C = 45.0f;

void pollTemp() {
  const uint32_t now = millis();
  if (!tempRequested) {
    if (now - tempLastReqMs >= 1000) {
      if (dsState == SENSOR_ERROR && now - lastDsRetryMs >= 5000) {  // sensor was unplugged: search again
        lastDsRetryMs = now;
        dallas.begin();
      }
      dallas.requestTemperatures();
      tempRequested = true;
      tempReqMs = now;
    }
  } else if (now - tempReqMs >= 400) {  // 11-bit conversion needs ~375 ms
    const float t = dallas.getTempCByIndex(0);
    tempRequested = false;
    tempLastReqMs = now;
    if (t == DEVICE_DISCONNECTED_C || t == 85.0f) {
      dsState = SENSOR_ERROR;
    } else if (t < TEMP_MIN_C || t > TEMP_MAX_C) {
      dsState = SENSOR_WARNING;  // sensor works, but this is not a plausible contact temperature
      tempValue = t;
    } else {
      dsState = SENSOR_OK;
      tempValue = t;
      tempValidMs = now;
      tempEverValid = true;
    }
  }
}

/* ---------------------------------------------------------------
 * AD8232 ECG - own FreeRTOS task, higher priority than loop(),
 * sampled on a fixed RTOS tick so OLED / I2C work cannot cause jitter.
 * Raw ADC values only; no filtering, no interpretation, no diagnosis.
 * --------------------------------------------------------------- */
volatile bool loPlus = false, loMinus = false;
EcgBatchCallback ecgCb = nullptr;

void ecgTask(void*) {
  EcgBatch batch;
  memset(&batch, 0, sizeof(batch));
  uint32_t seq = 0;
  const TickType_t period = pdMS_TO_TICKS(1000 / ECG_SAMPLE_RATE_HZ);
  TickType_t last = xTaskGetTickCount();

  for (;;) {
    vTaskDelayUntil(&last, period);
    const bool lp = digitalRead(PIN_ECG_LO_PLUS);
    const bool lm = digitalRead(PIN_ECG_LO_MINUS);
    loPlus = lp;
    loMinus = lm;
    batch.samples[batch.count++] = (uint16_t)analogRead(PIN_ECG_OUT);
    batch.leadOffPlus = batch.leadOffPlus || lp;
    batch.leadOffMinus = batch.leadOffMinus || lm;

    if (batch.count >= ECG_BATCH_SIZE) {
      batch.sequence = ++seq;
      batch.capturedAtMs = millis();
      if (ecgCb) ecgCb(batch);  // must not block (it only enqueues)
      batch.count = 0;
      batch.leadOffPlus = false;
      batch.leadOffMinus = false;
    }
  }
}

}  // namespace

namespace Sensors {

bool begin() {
  pinMode(PIN_ECG_LO_PLUS, INPUT);
  pinMode(PIN_ECG_LO_MINUS, INPUT);
  analogReadResolution(12);                      // 0..4095
  analogSetPinAttenuation(PIN_ECG_OUT, ADC_11db);  // full 0-3.3 V range

  startMax();

  dallas.begin();
  dallas.setWaitForConversion(false);
  dallas.setResolution(11);
  const bool dsFound = dallas.getDeviceCount() > 0;
  dsState = dsFound ? SENSOR_UNKNOWN : SENSOR_ERROR;
  Serial.println(dsFound ? "[sensors] DS18B20 ready" : "[sensors] DS18B20 NOT found (check GPIO4 + 4.7k pull-up)");

  xTaskCreatePinnedToCore(ecgTask, "ecg", 4096, nullptr, 3, nullptr, 1);
  return maxFound && dsFound;
}

void poll() {
  pollMax();
  pollTemp();
}

void onEcgBatch(EcgBatchCallback cb) { ecgCb = cb; }

Vitals snapshot() {
  Vitals v;
  const uint32_t now = millis();

  v.fingerPresent = fingerNow;
  const bool fresh = fingerNow && lastComputeMs != 0 && (now - lastComputeMs) <= RESULT_FRESH_MS;
  v.heartRateValid = fresh && hrOk;
  v.heartRate = hrValue;
  v.spo2Valid = fresh && spo2Ok;
  v.spo2 = spo2Value;

  v.temperatureValid = tempEverValid && dsState == SENSOR_OK && (now - tempValidMs) <= 3000;
  v.temperature = tempValue;

  v.leadOffPlus = loPlus;
  v.leadOffMinus = loMinus;

  if (!maxFound || (now - lastSampleMs) > 2000) v.max30102 = SENSOR_ERROR;
  else if (!fingerNow) v.max30102 = SENSOR_WARNING;  // working, waiting for a finger
  else v.max30102 = SENSOR_OK;
  v.ds18b20 = dsState;
  v.ad8232 = (loPlus || loMinus) ? SENSOR_WARNING : SENSOR_OK;

  v.capturedAtMs = now;
  return v;
}

}  // namespace Sensors
