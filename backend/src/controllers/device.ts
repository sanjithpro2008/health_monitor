import type { Request, Response } from 'express';
import { z } from 'zod';
import { acknowledgeOldestIncoming } from '../services/ambulanceService';
import { getDevice, listDevices, setActivePatient, touchDevice } from '../services/deviceService';
import { type EcgBody, ingestEcg } from '../services/ecgService';
import { findPatient } from '../services/patientService';
import { callNext, createToken } from '../services/queueService';
import { type TelemetryBody, ingestTelemetry } from '../services/telemetryService';
import type { activePatientSchema, deviceButtonSchema } from '../types/schemas';

export const deviceTelemetry = (req: Request, res: Response): void => {
  res.json(ingestTelemetry(req.body as TelemetryBody));
};

export const deviceEcg = (req: Request, res: Response): void => {
  res.json(ingestEcg(req.body as EcgBody));
};

/** GET /api/devices - array in the shape the Bolt frontend expects. */
export const devicesList = (_req: Request, res: Response): void => {
  res.json(listDevices());
};

/** GET /api/device/status - overall ESP32 connection summary plus per-device sensor status. */
export const deviceStatus = (_req: Request, res: Response): void => {
  const devices = listDevices();
  res.json({
    connected: devices.some((d) => d.is_connected),
    devices,
  });
};

/** PUT /api/device/active-patient - staff chooses which patient the ESP32 readings belong to. */
export const deviceActivePatient = (req: Request, res: Response): void => {
  const { deviceId, patientId } = req.body as z.infer<typeof activePatientSchema>;
  res.json(setActivePatient(deviceId, patientId));
};

/**
 * POST /api/device/button - the three hardware buttons.
 * Responds with a short ASCII `message` that the ESP32 shows on its OLED.
 */
export const deviceButton = (req: Request, res: Response): void => {
  const { deviceId, action, completeCurrent } = req.body as z.infer<typeof deviceButtonSchema>;
  touchDevice(deviceId);

  switch (action) {
    case 'generate_token': {
      const info = getDevice(deviceId);
      const patient = info?.active_patient_id ? findPatient(info.active_patient_id) : null;
      const token = createToken({
        token_number: null,
        patient_id: patient ? patient.id : null,
        patient_name: patient ? patient.name : 'Walk-in patient',
        priority: 'normal',
      });
      res.status(201).json({ ok: true, action, message: `Token ${token.token_number}`, token });
      return;
    }
    case 'next_patient': {
      const result = callNext(completeCurrent);
      res.json({
        ok: true,
        action,
        message: result.called ? `Now serving ${result.called.token_number}` : 'Queue is empty',
        called: result.called,
        completed: result.completed,
      });
      return;
    }
    case 'acknowledge': {
      const transfer = acknowledgeOldestIncoming();
      res.json({
        ok: true,
        action,
        message: transfer ? 'Ambulance ack sent' : 'No incoming patient',
        transfer,
      });
      return;
    }
  }
};
