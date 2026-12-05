import { groupPatientTabs, rememberTab, rememberedTab, sectionOf, type PatientFileTab } from './patient-file-sections';

class MemoryStorage implements Storage {
  private data = new Map<string, string>();
  get length(): number {
    return this.data.size;
  }
  clear(): void {
    this.data.clear();
  }
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  key(index: number): string | null {
    return [...this.data.keys()][index] ?? null;
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
}

const tab = (id: string): PatientFileTab => ({ id, label: `users.tab_${id}`, icon: 'fa-solid fa-circle' });
const ALL = [
  'profile',
  'measurements',
  'body_composition',
  'menus',
  'water',
  'patient_profile',
  'fixed_guidelines',
  'patient_events',
  'diary',
  'appointments',
  'consent',
  'forms',
].map(tab);

describe('secciones de la ficha del paciente', () => {
  it('reparte las doce pestañas en cinco secciones por tarea', () => {
    const sections = groupPatientTabs(ALL);
    expect(sections.map((section) => section.id)).toEqual(['summary', 'tracking', 'plan', 'adherence', 'admin']);
    expect(sections.map((section) => section.tabs.map((t) => t.id))).toEqual([
      ['profile', 'patient_profile'],
      ['measurements', 'body_composition', 'water'],
      ['menus', 'fixed_guidelines'],
      ['diary', 'patient_events'],
      ['appointments', 'consent', 'forms'],
    ]);
  });

  it('sin permisos, las secciones vacías desaparecen', () => {
    const sections = groupPatientTabs(['profile', 'measurements', 'menus'].map(tab));
    expect(sections.map((section) => section.id)).toEqual(['summary', 'tracking', 'plan']);
  });

  it('una pestaña nueva sin sección no se pierde: va a Resumen', () => {
    const sections = groupPatientTabs([tab('profile'), tab('nueva')]);
    expect(sections[0].tabs.map((t) => t.id)).toEqual(['profile', 'nueva']);
  });

  it('encuentra la sección de una pestaña', () => {
    expect(sectionOf(groupPatientTabs(ALL), 'water')?.id).toBe('tracking');
    expect(sectionOf(groupPatientTabs(ALL), 'no-existe')).toBeUndefined();
  });

  describe('recordar la pestaña por paciente', () => {
    it('devuelve la última abierta de cada paciente', () => {
      const storage = new MemoryStorage();
      rememberTab('p1', 'diary', storage);
      rememberTab('p2', 'menus', storage);
      rememberTab('p1', 'water', storage);
      expect(rememberedTab('p1', storage)).toBe('water');
      expect(rememberedTab('p2', storage)).toBe('menus');
      expect(rememberedTab('p3', storage)).toBeNull();
    });

    it('olvida a los más antiguos para no crecer sin fin', () => {
      const storage = new MemoryStorage();
      for (let i = 0; i < 45; i++) rememberTab(`p${i}`, 'menus', storage);
      expect(rememberedTab('p0', storage)).toBeNull();
      expect(rememberedTab('p44', storage)).toBe('menus');
    });

    it('un valor corrupto no rompe la ficha', () => {
      const storage = new MemoryStorage();
      storage.setItem('patient-file-tab', '{roto');
      expect(rememberedTab('p1', storage)).toBeNull();
    });
  });
});
