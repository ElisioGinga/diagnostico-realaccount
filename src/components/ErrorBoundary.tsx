import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Application error boundary:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#f3f6fb] p-4 text-[#0b1f3a]">
          <div className="w-full max-w-md rounded-2xl border border-[#d9e2ee] bg-white p-7 text-center shadow-sm">
            <h1 className="text-lg font-extrabold text-[#0b1f3a]">
              Ocorreu um erro inesperado
            </h1>
            <p className="mt-2 text-sm text-[#516278]">
              Recarregue a página para tentar novamente.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[#0b7a5c] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-[#08644b]"
            >
              Recarregar página
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
