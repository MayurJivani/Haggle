/** Futile Party helper (https://club.futile.studio/party.js); a no-op outside a party, missing if the Club is unreachable. */
interface Window {
  FutileParty?: {
    active: boolean;
    isHost: boolean;
    name: string;
    code: string;
    room(code: string): void;
    caps(list: string[]): void;
    on(cmd: string, fn: (arg?: unknown) => void): void;
    results(rows: { name: string; score: number; team?: string; role?: string }[], opts?: { rounds?: number; highlights?: string[]; over?: boolean }): void;
    back(): void;
  };
}
