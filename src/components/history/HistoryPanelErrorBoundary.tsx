"use client";

import { Component, type ErrorInfo, type ReactNode } from "react";

type Props = {
  children: ReactNode;
  onBack: () => void;
};

type State = { message: string | null };

export class HistoryPanelErrorBoundary extends Component<Props, State> {
  state: State = { message: null };

  static getDerivedStateFromError(error: Error): State {
    return { message: error.message || "Unknown error" };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("History panel error:", error, info.componentStack);
  }

  render() {
    if (this.state.message) {
      return (
        <div className="flex h-full flex-col p-4">
          <p className="text-sm font-medium">Could not show history</p>
          <p className="mt-2 text-sm text-[var(--muted)]">
            Some location data from Recorder could not be displayed. You can go
            back and try another day or person.
          </p>
          <button
            type="button"
            className="fmt-primary-btn mt-4"
            onClick={() => {
              this.setState({ message: null });
              this.props.onBack();
            }}
          >
            Back to people
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}