export function normalizeDegrees(value: number) {
  return ((value + 180) % 360 + 360) % 360 - 180;
}

export function headingErrorDegrees(currentDeg: number, targetDeg: number) {
  return normalizeDegrees(targetDeg - currentDeg);
}
