import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
  fallbackTitle?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = { hasError: false, message: '' };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'An unexpected rendering error occurred.',
    };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('RunwayPulse ErrorBoundary caught error:', error, info.componentStack);
  }

  private handleReload = () => {
    this.setState({ hasError: false, message: '' });
  };

  public render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="flex min-h-[320px] items-center justify-center rounded-lg bg-[#F8FAFC] p-6 text-[#0F172A] dark:bg-[#090E1A] dark:text-[#F1F5F9]"
        >
          <div className="w-full max-w-md rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-6 dark:border-[#1E293B] dark:bg-[#0F172A]">
            <div className="flex items-center gap-2.5 text-[#DC2626] dark:text-[#F87171]">
              <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden="true" />
              <h1 className="text-base font-semibold">
                {this.props.fallbackTitle ?? 'Console View Interrupted'}
              </h1>
            </div>
            <p className="mt-2 text-[13px] leading-relaxed text-[#64748B] dark:text-[#94A3B8]">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={this.handleReload}
              className="mt-4 inline-flex items-center gap-1.5 rounded-md bg-[#0F172A] px-3.5 py-2 text-[13px] font-medium text-white hover:bg-[#1E293B] dark:bg-[#2563EB] dark:hover:bg-[#1D4ED8] cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset View
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
