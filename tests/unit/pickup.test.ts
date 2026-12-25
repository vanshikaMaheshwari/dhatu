import { describe, expect, it } from 'vitest';
import { mapsUrl, slotChoices, whatsappUrl } from '../../src/lib/pickup';

describe('pickup helpers', () => {
  it('offers today evening, tomorrow morning and tomorrow evening in India time', () => {
    // 20:00 UTC on 25 Dec = 01:30 IST on 26 Dec
    const s = slotChoices(new Date('2026-12-25T20:00:00Z'));
    expect(s.map((x) => [x.date, x.part])).toEqual([
      ['2026-12-26', 'evening'], ['2026-12-27', 'morning'], ['2026-12-27', 'evening'],
    ]);
  });

  it('WhatsApp links use the saved number, or none at all (never a made-up one)', () => {
    expect(whatsappUrl('hi there', '98765 43210')).toBe('https://wa.me/919876543210?text=hi%20there');
    expect(whatsappUrl('hi', '+91 98765-43210')).toBe('https://wa.me/919876543210?text=hi');
    expect(whatsappUrl('hi', null)).toBe('https://wa.me/?text=hi');
    expect(whatsappUrl('hi', '123')).toBe('https://wa.me/?text=hi');
  });

  it('map links carry only the coordinates', () => {
    expect(mapsUrl(28.6712, 77.2702)).toBe('https://www.google.com/maps/search/?api=1&query=28.6712,77.2702');
  });
});
