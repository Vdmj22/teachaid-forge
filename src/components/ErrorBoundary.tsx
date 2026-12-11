import { Component, type ErrorInfo, type ReactNode } from "react";
import { RefreshCw, AlertTriangle } from "lucide-react";
import { reportLovableError } from "@/lib/lovable-error-reporting";

interface SectionErrorBoundaryProps {
  name: string;
  title?: string;
  description?: string;
  resetKey?: string | number;
  onReset?: () => void;
  children: ReactNode;
}

interface SectionErrorBoundaryState {
  error: Error | null;
}

/**
 * Localized React ErrorBoundary for heavy rendering surfaces (PaperSheet, Slides,
 * Question Bank cards, Ingest review) so a single rendering failure never crashes
 * navigation or unsaved editor state.
 */
export class SectionErrorBoundary extends Component<
  SectionErrorBoundaryProps,
  SectionErrorBoundaryState
> {
  override state: SectionErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): SectionErrorBoundaryState {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[${this.props.name}] render error:`, error, info.componentStack);
    reportLovableError(error, {
      boundary: this.props.name,
      componentStack: info.componentStack?.slice(0, 600),
    });
  }

  override componentDidUpdate(prevProps: SectionErrorBoundaryProps) {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  private handleRetry = () => {
    this.setState({ error: null });
    this.props.onReset?.();
  };

  override render() {
    if (!this.state.error) return this.props.children;
    return (
      <div
        role="alert"
        className="no-print mx-auto my-4 max-w-xl rounded-xl border border-destructive/40 bg-card p-6 text-center shadow-paper"
      >
        <AlertTriangle className="mx-auto mb-3 size-8 text-destructive" />
        <h2 className="font-display text-lg font-bold text-foreground">
          {this.props.title ?? "This section could not be displayed"}
        </h2>
        <p className="mt-1.5 text-sm text-muted-foreground">
          {this.props.description ??
            "An unexpected rendering error occurred here. Your navigation and saved data are safe."}
        </p>
        <button
          type="button"
          onClick={this.handleRetry}
          className="mt-4 inline-flex items-center gap-2 rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground hover:bg-muted"
        >
          <RefreshCw className="size-4" />
          Try again
        </button>
      </div>
    );
  }
}
