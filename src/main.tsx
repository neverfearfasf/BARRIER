import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

interface ErrorBoundaryState {
  hasError: boolean;
}

class ErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#111318] text-[#F1F3F7] flex flex-col items-center justify-center p-6 text-center gap-4">
          <h1 className="text-2xl font-bold tracking-tight">BARRIER hit an unexpected error</h1>
          <p className="text-sm text-[#9BA3B4] max-w-sm">
            Reload the page to jump back in. If this keeps happening, clear your cached tab.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="px-5 py-2.5 rounded-xl bg-[#FF5E5B] hover:bg-[#ff706d] text-white text-sm font-semibold cursor-pointer"
          >
            Reload Game
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
