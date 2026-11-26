export interface WaterIntakeDto {
  id: string;
  tenantId: string;
  patientId: string;
  recordDate: string; // YYYY-MM-DD
  amountMl: number;
  /** Objetivo ya resuelto por el backend (perfil → centro → 2000). */
  goalMl: number;
  /** `amountMl >= goalMl`, calculado por el servidor contra el objetivo real. */
  isGoalReached: boolean;
}

/** `GET …/water-intake/goal`: el objetivo resuelto aunque el paciente no tenga registros. */
export interface WaterGoalDto {
  goalMl: number;
}

export interface UpdateWaterIntakeRequest {
  amountMl: number;
}
