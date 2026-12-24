import { useQueryClient } from "@tanstack/react-query";

// Standalone build: in the Muse version these field props were derived
// from the server action schemas by a build macro. Here they are plain
// constants with the same limits, spread onto inputs/textareas the same
// way ({...FIELDS.saveProject.name}).

interface FieldProps {
  maxLength: number;
  required?: boolean;
}

const f = (maxLength: number, required = false): FieldProps =>
  required ? { maxLength, required: true } : { maxLength };

export const FIELDS = {
  addPoint: { name: f(40, true), code: f(40) },
  importPoints: {
    newProjectName: f(160),
    points: { name: f(40, true) },
  },
  saveBenchmark: { name: f(80, true), description: f(2000) },
  saveClient: {
    name: f(160, true), phone: f(40), email: f(160), company: f(160),
    wilaya: f(80), commune: f(80), notes: f(2000),
  },
  saveCompanyProfile: { companyName: f(160) },
  saveEquipment: {
    name: f(160, true), model: f(120), serial: f(80), notes: f(2000),
  },
  saveJob: { name: f(160, true) },
  saveLibraryItem: { name: f(200, true), link: f(2000), sizeLabel: f(40) },
  saveNote: { title: f(160, true), body: f(20000) },
  saveProject: {
    name: f(160, true), wilaya: f(80), commune: f(80), client: f(120),
    crs: f(80), datum: f(80),
  },
  saveQuantityItem: { name: f(160, true), unit: f(20, true) },
  saveSiteNote: { title: f(160, true), body: f(20000) },
  saveSketch: { name: f(160, true) },
  saveTask: { title: f(200, true) },
};

export function useInvalidate() {
  const queryClient = useQueryClient();
  return () => void queryClient.invalidateQueries({ queryKey: ["state"] });
}
