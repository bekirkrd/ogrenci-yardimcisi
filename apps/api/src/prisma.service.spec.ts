import { poolUrl } from './prisma.service';

describe('database connection budget', () => {
  const local = 'postgresql://localhost/fixture?schema=public';
  it('bounds pool and timeouts without losing schema', () => {
    const p = new URL(poolUrl(local)).searchParams;
    expect(Object.fromEntries(p)).toEqual({
      schema: 'public',
      connection_limit: '8',
      connect_timeout: '5',
      pool_timeout: '5',
    });
  });
  it.each(['pool_timeout=0', 'connection_limit=33', 'connect_timeout=-1'])(
    'rejects %s',
    (setting) => {
      expect(() => poolUrl(local + '&' + setting)).toThrow();
    },
  );
});
