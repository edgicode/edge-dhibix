declare module "bun:test" {
  export function describe(name: string, fn: () => void): void;
  export function it(name: string, fn: () => void | Promise<void>): void;
  export function beforeEach(fn: () => void | Promise<void>): void;
  export function afterEach(fn: () => void | Promise<void>): void;
  export function mock<T extends (...args: never[]) => unknown>(
    fn: T
  ): T & { mock: { calls: unknown[][] } };
  export function expect(value: unknown): {
    toBe(expected: unknown): void;
    toBeNull(): void;
    toEqual(expected: unknown): void;
    toBeInstanceOf(cls: unknown): void;
    rejects: {
      toBeInstanceOf(cls: unknown): Promise<void>;
    };
  };
}
