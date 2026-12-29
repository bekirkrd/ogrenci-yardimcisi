export type HealthState = 'ok' | 'error';

export interface HealthCheckResponse {
  status: HealthState;
  checks?: {
    database: HealthState;
    redis: HealthState;
  };
}
