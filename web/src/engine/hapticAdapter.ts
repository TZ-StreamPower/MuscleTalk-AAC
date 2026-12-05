export type HapticPattern = 'TICK' | 'SELECT' | 'CONFIRM' | 'REJECT';

export interface HapticEvent {
  pattern: HapticPattern;
  timestampMs: number;
  deliveredToHardware: boolean;
  adapterId: string;
}

/**
 * Reserved Hardware Haptic Adapter Interface.
 * M5Stack CoreS3 does NOT guarantee vibration hardware unless an external actuator
 * module is attached; NoopHapticAdapter is the safe default and never assumes motor presence.
 */
export interface HapticAdapter {
  readonly adapterId: string;
  readonly hardwarePresent: boolean;
  trigger(pattern: HapticPattern, timestampMs?: number): HapticEvent;
}

export class ReservedNoopHapticAdapter implements HapticAdapter {
  public readonly adapterId = 'cores3-haptic-stub-v0.3';
  public readonly hardwarePresent = false;

  trigger(pattern: HapticPattern, timestampMs = Date.now()): HapticEvent {
    return {
      pattern,
      timestampMs,
      deliveredToHardware: false,
      adapterId: this.adapterId,
    };
  }
}
