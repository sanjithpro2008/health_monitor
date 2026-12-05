#pragma once
/*
 * RuralCare ESP32 firmware - configuration
 * ---------------------------------------------------------------
 * This is the ONLY file you normally edit: Wi-Fi, backend address, device name.
 * The backend IP is defined once here (BACKEND_HOST) and used by communication.cpp.
 *
 * PROTOTYPE ONLY. Readings are experimental and NOT a medical device or diagnosis.
 */
#include <Arduino.h>

/* ======================= USER SETTINGS ======================= */

#define WIFI_SSID        "YOUR_WIFI_NAME"
#define WIFI_PASSWORD    "YOUR_WIFI_PASSWORD"

// Laptop running the backend (same Wi-Fi network). Find it with `ipconfig` (Windows)
// -> "IPv4 Address", or read it from the backend start-up log.
#define BACKEND_HOST     "192.168.1.100"
#define BACKEND_PORT     5000

// Must equal DEVICE_API_KEY in backend/.env. Leave "" when the backend key is disabled.
#define API_KEY          ""

#define DEVICE_ID        "RURALCARE-ESP32-01"

// Patient the readings belong to (code such as "P001" / "RC-0001").
// Leave "" to let hospital/clinic staff pick the patient in the dashboard
// (PUT /api/device/active-patient). Unknown codes are reported by the backend, not saved.
#define PATIENT_ID       ""

#define FIRMWARE_VERSION "1.0.0"

/* ======================= PIN MAP (do not change without a reason) ======================= */

#define PIN_I2C_SDA        21   // MAX30102 + OLED share the I2C bus
#define PIN_I2C_SCL        22
#define PIN_DS18B20         4   // 4.7k pull-up to 3.3V
#define PIN_ECG_OUT        34   // AD8232 OUTPUT, ADC1 (usable while Wi-Fi is on)
#define PIN_ECG_LO_PLUS    35   // AD8232 LO+  (input-only pin)
#define PIN_ECG_LO_MINUS   39   // AD8232 LO-  (input-only pin)
#define PIN_BTN_TOKEN      32   // Generate token  -> GND (INPUT_PULLUP)
#define PIN_BTN_NEXT       33   // Next patient    -> GND (INPUT_PULLUP)
#define PIN_BTN_ACK        27   // Acknowledge     -> GND (INPUT_PULLUP)
#define PIN_BUZZER         26   // active buzzer module (use a transistor if it draws > 12 mA)
#define PIN_LED_RED        16   // via 220 ohm
#define PIN_LED_GREEN      17   // via 220 ohm

/* ======================= TUNING ======================= */

// ECG sampling. Must divide 1000 evenly (100, 125, 200, 250, 500) - the sampler runs on a 1 ms RTOS tick.
#define ECG_SAMPLE_RATE_HZ   250
#define ECG_BATCH_SIZE       50     // samples per HTTP request (25-50 recommended; backend max 500)
#define ECG_QUEUE_LEN        40     // batches kept in RAM during an outage (~8 s at 250 Hz / 50)
static_assert(1000 % ECG_SAMPLE_RATE_HZ == 0, "ECG_SAMPLE_RATE_HZ must divide 1000");
static_assert(ECG_BATCH_SIZE >= 1 && ECG_BATCH_SIZE <= 500, "ECG_BATCH_SIZE out of range");

#define TELEMETRY_INTERVAL_MS  1000
#define TELEMETRY_QUEUE_LEN    30   // ~30 s of vitals kept during an outage

#define HTTP_TIMEOUT_MS        2500
#define WIFI_RETRY_MS          5000
#define BACKEND_RETRY_MS       1000

// MAX30102: raw IR level below this means "no finger on the sensor"
#define FINGER_IR_THRESHOLD    50000

// OLED 0.96" SSD1306
#define OLED_WIDTH     128
#define OLED_HEIGHT    64
#define OLED_ADDRESS   0x3C
