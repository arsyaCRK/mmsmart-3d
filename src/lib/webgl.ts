let cachedSupport: boolean | null = null;

interface LoseContextExt {
  loseContext?: () => void;
}

interface ProbeContext {
  getExtension?: (name: string) => LoseContextExt | null;
}

/**
 * Probes WebGL2 / WebGL1 availability once, caches the result, and immediately
 * releases the temporary context via WEBGL_lose_context so we never leak a GPU
 * context slot (especially important on iOS Safari / low-end GPUs).
 *
 * Strictly zero `three` imports so the initial UI shell stays isolated.
 */
export function isWebGLSupported(): boolean {
  if (cachedSupport !== null) {
    return cachedSupport;
  }

  if (typeof document === 'undefined') {
    cachedSupport = false;
    return false;
  }

  try {
    const canvas = document.createElement('canvas');
    if (!canvas || typeof canvas.getContext !== 'function') {
      cachedSupport = false;
      return false;
    }

    const ctx =
      (canvas.getContext('webgl2') as ProbeContext | null) ??
      (canvas.getContext('webgl') as ProbeContext | null);

    if (!ctx) {
      cachedSupport = false;
      return false;
    }

    try {
      const loseExt = ctx.getExtension?.('WEBGL_lose_context');
      loseExt?.loseContext?.();
    } catch {
      // Some minimal or mocked WebGL implementations may not expose getExtension.
    }

    cachedSupport = true;
    return true;
  } catch {
    cachedSupport = false;
    return false;
  }
}

export function resetWebGLCacheForTest(): void {
  cachedSupport = null;
}
