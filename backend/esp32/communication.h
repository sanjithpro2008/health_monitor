#pragma once
#include <Arduino.h>
#include "sensor_manager.h"

enum ButtonAction : uint8_t {
  BTN_GENERATE_TOKEN = 0,
  BTN_NEXT_PATIENT = 1,
  BTN_ACKNOWLEDGE = 2,
};

/**
 * Networking runs in its own FreeRTOS task on core 0, so slow HTTP requests or Wi-Fi
 * reconnects can never stall sensor sampling. Data waits in small bounded queues.
 */
namespace Comm {
/** Starts Wi-Fi and the networking task. Call before Sensors::begin(). */
void begin();

/** Thread-safe, non-blocking. When a queue is full the OLDEST item is dropped. */
void enqueueTelemetry(const Vitals& vitals);
void enqueueEcg(const EcgBatch& batch);

/** Sends a hardware-button action (POST /api/device/button). */
void requestButton(ButtonAction action);

bool wifiConnected();
bool backendReachable();
int rssi();
String ipAddress();
uint8_t ecgPending();
uint32_t ecgDropped();

/** Copies a new short message from the backend / network layer (shown on the OLED). */
bool takeMessage(char* out, size_t len);
}  // namespace Comm
