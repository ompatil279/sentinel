// Rounded office centers for visualization. They are not device locations.
export const offices: Record<string, [number, number]> = {
  Pune: [18.52, 73.86],
  Mumbai: [19.08, 72.88],
  Delhi: [28.61, 77.21],
  Chennai: [13.08, 80.27],
  Hyderabad: [17.39, 78.49],
  Kochi: [9.93, 76.27],
  Bengaluru: [12.97, 77.59],
  Ahmedabad: [23.02, 72.57],
};
export type Places = {
  counts: Record<string, number>;
  paths: Record<string, number>;
};
