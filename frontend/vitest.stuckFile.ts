import inspector from 'node:inspector';
import type { Plugin } from 'vitest/config';
import type { Reporter, TestCase, TestModule } from 'vitest/node';

const TICK_MS = 5_000;

/**
 * Ends a run in which one test file has gone silent: nothing started or finished
 * in it for `silentMs`.
 *
 * `testTimeout` is a timer inside the worker, so it cannot fire while a test
 * spins in synchronous code (an endless re-render inside act(), say): the run
 * then waits for ever, without naming the file. This runs in Vitest's main
 * process, which is still responsive. It counts its own ticks rather than wall
 * time, so a computer that slept is not mistaken for a stuck test.
 */
export function stuckFileGuard(silentMs: number): Plugin {
  return {
    name: 'stuck-file-guard',
    configureVitest({ vitest }) {
      // Watch mode has somebody watching; a debugger pauses tests on purpose.
      if (vitest.config.watch || vitest.config.inspector.enabled || inspector.url()) return;
      vitest.config.reporters.push(new StuckFileReporter(silentMs));
    },
  };
}

class StuckFileReporter implements Reporter {
  /** Ticks since the last news, per running file. */
  private silent = new Map<string, number>();
  private lastTest = new Map<string, string>();
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(private silentMs: number) {}

  onTestRunStart() {
    this.timer = setInterval(() => this.tick(), TICK_MS);
    this.timer.unref();
  }

  onTestModuleQueued(file: TestModule) {
    this.silent.set(file.moduleId, 0);
  }

  onTestModuleStart(file: TestModule) {
    this.silent.set(file.moduleId, 0);
  }

  onTestCaseResult(test: TestCase) {
    this.silent.set(test.module.moduleId, 0);
    this.lastTest.set(test.module.moduleId, test.fullName);
  }

  onTestModuleEnd(file: TestModule) {
    this.silent.delete(file.moduleId);
  }

  onTestRunEnd() {
    clearInterval(this.timer);
  }

  private tick() {
    for (const [file, ticks] of this.silent) {
      this.silent.set(file, ticks + 1);
      if ((ticks + 1) * TICK_MS < this.silentMs) continue;
      console.error(
        `\nStuck test file: ${file}\n` +
          `Nothing started or finished in it for ${this.silentMs / 1000} s, so the run is stopped.\n` +
          `Last test it reported: ${this.lastTest.get(file) ?? 'none'} (later results may be unsent). ` +
          `Look for an endless loop or re-render in a test after it.`
      );
      process.exit(1);
    }
  }
}
