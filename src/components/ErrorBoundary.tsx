import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
  compact?: boolean;
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected rendering error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[FolioPro ErrorBoundary]', error, info.componentStack);
  }

  private handleReset = () => {
    this.setState({ hasError: false, message: '' });
    this.props.onReset?.();
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    if (this.props.compact) {
      return (
        <div
          role="alert"
          className="glass-surface my-4 rounded-2xl border border-amber-500/30 p-5 text-center"
        >
          <AlertTriangle className="mx-auto h-6 w-6 text-amber-500" />
          <h3 className="mt-2 font-editorial text-base font-bold text-[var(--text-heading)]">
            Something went wrong loading this section
          </h3>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            {this.state.message}
          </p>
          <div className="mt-4 flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={this.handleReset}
              className="glass-btn-accent inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Try Again
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="glass-pill rounded-full px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)] cursor-pointer"
            >
              Reload Page
            </button>
          </div>
        </div>
      );
    }

    return (
      <div className="folio-glass-backdrop flex min-h-dvh w-full items-center justify-center p-4">
        <div
          role="alert"
          className="glass-popover w-full max-w-md rounded-3xl p-6 text-center"
        >
          <span className="mx-auto inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
            <AlertTriangle className="h-5 w-5" />
          </span>
          <h1 className="mt-3 font-editorial text-xl font-bold text-[var(--text-heading)]">
            Something went wrong
          </h1>
          <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-muted)]">
            Your local notes are safely stored in this browser. Try recovering or
            reloading the page.
          </p>
          {this.state.message && (
            <p className="mt-2 truncate rounded-lg bg-[var(--bg-secondary)] px-3 py-1.5 font-mono text-[11px] text-[var(--text-muted)]">
              {this.state.message}
            </p>
          )}
          <div className="mt-5 flex items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={this.handleReset}
              className="glass-btn-accent inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Try Again
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="glass-pill rounded-full px-4 py-2 text-xs font-medium text-[var(--text-primary)] cursor-pointer"
            >
              Reload Page
            </button>
          </div>
        </div>
      </div>
    );
  }
}
