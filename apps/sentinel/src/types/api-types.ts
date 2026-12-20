export interface UiStatus {
  serving: boolean;
  started: string; // ISO 8601, UTC
  host: string;
  listen: string; // "127.0.0.1:8900"
  notice: string | null;
}
