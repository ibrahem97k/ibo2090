import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || 'هەڵەیەکی چاوەڕواننەکراو ڕوویدا',
    };
  }

  public componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('UI ErrorBoundary caught:', error, info);
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#090B0E] text-[#F4F5F7] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[#111419] border border-white/10 rounded-2xl p-8 text-center space-y-4">
            <h1 className="text-xl font-bold text-[#E5A93B]">کێشەیەک لە پیشانداندا ڕوویدا</h1>
            <p className="text-sm text-neutral-400 break-words">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 rounded-xl bg-[#E5A93B] text-[#090B0E] font-semibold text-sm hover:bg-[#F0B84D] transition-colors"
            >
              نوێکردنەوەی پەڕە
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
