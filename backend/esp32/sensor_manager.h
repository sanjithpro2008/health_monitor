#pragma once
#include <Arduino.h>
#include "config.h"

enum SensorState : uint8_t {
  SENSOR_UNKNOWN = 0,
  SENSOR_OK,
  SENSOR_WARNING,
  SENSOR_ERROR,
};

const char* sensorStateName(SensorState s);

/** One snapshot of everything measured. Invalid values are flagged, never guessed. */
struct Vitals {
  float heartRate = 0;
  float spo2 = 0;          // ESTIMATED from the MAX30102 red/IR ratio (not clinical grade)
  float temperature = 0;   // contact temperature in Celsius
  bool heartRateValid = false;
  bool spo2Valid = false;
  bool temperatureValid = false;
  bool fingerPresent = false;
  bool leadOffPlus = false;
  bool leadOffMinus = false;
  SensorState max30102 = SENSOR_UNKNOWN;
  SensorState ad8232 = SENSOR_UNKNOWN;
  SensorState ds18b20 = SENSOR_UNKNOWN;
  uint32_t capturedAtMs = 0;  // millis() when this snapshot was taken
};

/** A fixed-size block of raw 12-bit ECG ADC samples. */
struct EcgBatch {
  uint32_t sequence;       // 1, 2, 3 ... (lets the backend detect lost batches)
  uint32_t capturedAtMs;   // millis() when the last sample of the batch was taken
  bool leadOffPlus;        // true if LO+ was high at any time during the batch
  bool leadOffMinus;
  uint16_t count;
  uint16_t samples[ECG_BATCH_SIZE];
};

typedef void (*EcgBatchCallback)(const EcgBatch& batch);

namespace Sensors {
/** Call after Wire.begin(). Returns true when MAX30102 and DS18B20 were both found. */
bool begin();

/** Non-blocking; call from loop() as often as possible (MAX30102 FIFO + DS18B20 state machine). */
void poll();

/** Latest vitals with validity flags (heart rate / SpO2 / temperature / electrodes). */
Vitals snapshot();

/** Registered callback receives every completed ECG batch (called from the sampler task). */
void onEcgBatch(EcgBatchCallback cb);
}  // namespace Sensors
