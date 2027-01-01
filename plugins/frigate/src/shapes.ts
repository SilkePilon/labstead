export interface CameraConfig {
  enabled?: boolean;
  friendly_name?: string | null;
  record?: { enabled?: boolean; enabled_in_config?: boolean | null };
}
export interface FrigateConfig {
  cameras: Record<string, CameraConfig>;
}
export interface Space {
  total?: number;
  used?: number;
}
export interface Stats {
  cameras?: Record<string, { camera_fps?: number }>;
  detectors?: Record<string, { inference_speed?: number }>;
  service: { version: string; storage: Record<string, Space> };
}
export interface Detection {
  id: string;
  camera: string;
  label: string;
  start_time: number;
}
