import { DemoShell } from '../demo/DemoShell';
import { LiveShell } from './LiveShell';

// Replaced at build time, so each build holds only one of the two.
export const AppShell = import.meta.env.VITE_DEMO === 'true' ? DemoShell : LiveShell;
