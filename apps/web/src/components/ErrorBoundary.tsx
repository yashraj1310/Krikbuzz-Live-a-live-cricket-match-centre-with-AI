import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
  onResetRoute?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : 'An unexpected rendering error occurred.',
    };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error('[Krikbuzz UI ErrorBoundary]', error, info.componentStack);
  }

  private handleReload = () => {
    this.setState({ hasError: false, message: '' });
    if (this.props.onResetRoute) {
      this.props.onResetRoute();
    } else {
      window.location.assign('/');
    }
  };

  override render() {
    if (this.state.hasError) {
      return (
        <main className="mx-auto max-w-xl px-4 py-12">
          <div
            role="alert"
            className="rounded-2xl border border-rose-500/40 bg-white p-6 text-center shadow-sm dark:bg-slate-900"
          >
            <AlertTriangle className="mx-auto h-10 w-10 text-rose-500" aria-hidden="true" />
            <h1 className="mt-3 text-lg font-black text-slate-900 dark:text-white">
              Display Recovery Needed
            </h1>
            <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300">
              {this.state.message}
            </p>
            <div className="mt-5 flex justify-center gap-3">
              <button
                type="button"
                onClick={this.handleReload}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white transition hover:bg-emerald-500 dark:bg-emerald-500 dark:text-slate-950"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Return to Dashboard
              </button>
            </div>
          </div>
        </main>
      );
    }

    return this.props.children;
  }
}
