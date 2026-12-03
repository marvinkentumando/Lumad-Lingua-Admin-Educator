import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
  title?: string;
  description?: string;
  actionLabel?: string;
  resetKey?: string | number;
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected rendering error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('ErrorBoundary caught error:', error, info.componentStack);
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, errorMessage: '' });
    }
  }

  private handleReset = () => {
    this.setState({ hasError: false, errorMessage: '' });
    if (this.props.onReset) {
      this.props.onReset();
    } else if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const title = this.props.title ?? 'Something went wrong';
    const description =
      this.props.description ??
      'This view encountered an unexpected error. Your saved data is safe—try reloading to recover.';
    const actionLabel = this.props.actionLabel ?? 'Reload';

    return (
      <div className="mx-auto my-8 max-w-xl px-4">
        <div className="brand-card p-6 text-center sm:p-8" role="alert">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-[14px] border border-semantic-red/30 bg-semantic-red/10 text-semantic-red-dark">
            <AlertTriangle className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="font-display text-xl font-bold text-cream-text">{title}</h2>
          <p className="mt-2 text-sm text-cream-text2">{description}</p>
          {this.state.errorMessage && (
            <p className="mt-3 rounded-[12px] border border-cream-border bg-cream-tint/60 px-3 py-2 font-mono text-xs text-cream-text2 break-words">
              {this.state.errorMessage}
            </p>
          )}
          <div className="mt-5 flex justify-center">
            <button
              type="button"
              onClick={this.handleReset}
              className="brand-btn-primary inline-flex items-center gap-2 px-5 py-2.5 text-sm"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>{actionLabel}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}
