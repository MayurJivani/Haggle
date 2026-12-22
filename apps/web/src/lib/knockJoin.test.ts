import { describe, expect, it } from 'vitest';
import { parseRoomCode } from './knockJoin';

const origin = 'https://haggle.futile.studio';

describe('parseRoomCode', () => {
  it('takes a bare code or this site\'s room link', () => {
    expect(parseRoomCode(' abcd2345 ', origin)).toBe('ABCD2345');
    expect(parseRoomCode(`${origin}/room/ABCD2345`, origin)).toBe('ABCD2345');
    expect(parseRoomCode(`${origin}/room/ABCD2345/?x=1`, origin)).toBe('ABCD2345');
  });

  it('ignores other sites, other paths and the wrong shape', () => {
    expect(parseRoomCode('https://evil.example/room/ABCD2345', origin)).toBeNull();
    expect(parseRoomCode('https://haggle.futile.studio.evil.example/room/ABCD2345', origin)).toBeNull();
    expect(parseRoomCode(`${origin}/rooms`, origin)).toBeNull();
    expect(parseRoomCode('ABCD1234', origin)).toBeNull();
    expect(parseRoomCode('WIFI:S:home;T:WPA;P:pass;;', origin)).toBeNull();
  });
});
