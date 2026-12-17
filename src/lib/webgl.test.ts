import { afterEach, describe, expect, it, vi } from 'vitest';
import { isWebGLSupported, resetWebGLCacheForTest } from './webgl';

describe('isWebGLSupported', () => {
  afterEach(() => {
    resetWebGLCacheForTest();
    vi.restoreAllMocks();
  });

  it('returns true for WebGL2, immediately invokes WEBGL_lose_context, and caches the result', () => {
    const loseContext = vi.fn();
    const getExtension = vi.fn((name: string) =>
      name === 'WEBGL_lose_context' ? { loseContext } : null,
    );
    const mockContext = { getExtension };
    const getContext = vi.fn((type: string) => (type === 'webgl2' ? mockContext : null));

    const originalCreateElement = document.createElement.bind(document);
    const createElementSpy = vi
      .spyOn(document, 'createElement')
      .mockImplementation(((tagName: string) => {
        if (tagName === 'canvas') {
          return { getContext } as unknown as HTMLCanvasElement;
        }
        return originalCreateElement(tagName);
      }) as typeof document.createElement);

    expect(isWebGLSupported()).toBe(true);
    expect(getContext).toHaveBeenCalledWith('webgl2');
    expect(getExtension).toHaveBeenCalledWith('WEBGL_lose_context');
    expect(loseContext).toHaveBeenCalledTimes(1);
    expect(createElementSpy).toHaveBeenCalledTimes(1);

    // Second call uses cached value and does not create a second canvas
    expect(isWebGLSupported()).toBe(true);
    expect(createElementSpy).toHaveBeenCalledTimes(1);
    expect(loseContext).toHaveBeenCalledTimes(1);
  });

  it('falls back to WebGL1 when WebGL2 returns null and calls loseContext', () => {
    const loseContext = vi.fn();
    const mockContext = {
      getExtension: vi.fn((name: string) =>
        name === 'WEBGL_lose_context' ? { loseContext } : null,
      ),
    };
    const getContext = vi.fn((type: string) => (type === 'webgl' ? mockContext : null));

    vi.spyOn(document, 'createElement').mockImplementation(((tagName: string) => {
      if (tagName === 'canvas') {
        return { getContext } as unknown as HTMLCanvasElement;
      }
      return document.createElementNS('http://www.w3.org/1999/xhtml', tagName);
    }) as typeof document.createElement);

    expect(isWebGLSupported()).toBe(true);
    expect(getContext).toHaveBeenCalledWith('webgl2');
    expect(getContext).toHaveBeenCalledWith('webgl');
    expect(loseContext).toHaveBeenCalledTimes(1);
  });

  it('returns false when both webgl2 and webgl contexts return null', () => {
    const getContext = vi.fn(() => null);

    vi.spyOn(document, 'createElement').mockImplementation(((tagName: string) => {
      if (tagName === 'canvas') {
        return { getContext } as unknown as HTMLCanvasElement;
      }
      return document.createElementNS('http://www.w3.org/1999/xhtml', tagName);
    }) as typeof document.createElement);

    expect(isWebGLSupported()).toBe(false);
    expect(getContext).toHaveBeenCalledWith('webgl2');
    expect(getContext).toHaveBeenCalledWith('webgl');
  });

  it('returns false without rethrowing when canvas.getContext throws', () => {
    const getContext = vi.fn(() => {
      throw new Error('WebGL blocked by policy');
    });

    vi.spyOn(document, 'createElement').mockImplementation(((tagName: string) => {
      if (tagName === 'canvas') {
        return { getContext } as unknown as HTMLCanvasElement;
      }
      return document.createElementNS('http://www.w3.org/1999/xhtml', tagName);
    }) as typeof document.createElement);

    expect(() => isWebGLSupported()).not.toThrow();
    expect(isWebGLSupported()).toBe(false);
  });
});
