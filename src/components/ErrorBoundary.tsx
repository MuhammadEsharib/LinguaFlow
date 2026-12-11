import { Component, ErrorInfo, ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected rendering error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('LinguaFlow UI ErrorBoundary caught:', error, info.componentStack);
  }

  private handleReload = () => {
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="min-h-screen w-full bg-surface text-on-surface flex items-center justify-center p-6"
        >
          <div className="max-w-md w-full rounded-2xl bg-surface-elevated border border-outline-variant p-6 sm:p-8 shadow-sheet flex flex-col gap-4">
            <span className="font-mono text-xs font-semibold uppercase tracking-wider text-primary">
              Recovery View
            </span>
            <h1 className="font-display text-xl font-bold text-on-surface">
              Something interrupted this screen
            </h1>
            <p className="text-sm text-on-surface-variant leading-relaxed">
              Your workspace progress is saved locally and on the server. Reload the page to resume cleanly.
            </p>
            {this.state.message && (
              <p className="text-xs font-mono text-on-surface-variant bg-surface border border-outline-variant rounded-xl px-3 py-2 break-words">
                {this.state.message}
              </p>
            )}
            <div className="flex items-center gap-3 pt-1">
              <button
                type="button"
                onClick={this.handleReload}
                className="min-h-[44px] px-5 rounded-xl bg-primary text-on-primary text-sm font-semibold hover:bg-primary-hover transition-colors"
              >
                Reload LinguaFlow
              </button>
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, message: '' })}
                className="min-h-[44px] px-4 rounded-xl bg-surface border border-outline-variant text-on-surface text-sm font-semibold hover:border-primary/45 transition-colors"
              >
                Try again
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
