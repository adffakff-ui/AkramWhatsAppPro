import React from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { FIREBASE_CONSOLE_UPGRADE_URL } from '../firebase';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  isQuotaError: boolean;
}

export class FirebaseErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '', isQuotaError: false };
  }

  private handleUnhandledRejection = (event: PromiseRejectionEvent) => {
    const err = event.reason;
    const msg = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
    if (msg.includes('"operationType"') && msg.includes('"authInfo"')) {
      event.preventDefault();
      const isQuotaError = msg.includes('Quota exceeded') || msg.includes('Free daily');
      this.setState({
        hasError: true,
        message: msg,
        isQuotaError,
      });
    }
  };

  componentDidMount() {
    window.addEventListener('unhandledrejection', this.handleUnhandledRejection);
  }

  componentWillUnmount() {
    window.removeEventListener('unhandledrejection', this.handleUnhandledRejection);
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const msg = error?.message || '';
    const isQuotaError = msg.includes('Quota exceeded') || msg.includes('Free daily');
    return {
      hasError: true,
      message: msg,
      isQuotaError,
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          className="min-h-screen bg-gray-950 text-white flex items-center justify-center p-4"
          dir="rtl"
        >
          <div className="max-w-md w-full bg-gray-900 border border-red-500/30 rounded-3xl p-6 shadow-2xl space-y-4 text-center">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-red-500/15 text-red-400 flex items-center justify-center">
              <AlertCircle className="w-7 h-7" />
            </div>
            <h2 className="font-bold text-lg text-white">
              {this.state.isQuotaError
                ? 'تم بلوغ الحد اليومي المجاني لقاعدة البيانات'
                : 'حدث خطأ أثناء الاتصال بقاعدة البيانات'}
            </h2>
            <p className="text-xs text-gray-300 leading-relaxed">
              {this.state.isQuotaError
                ? 'تتجدد حصة الاستخدام المجاني تلقائياً في منتصف الليل بتوقيت المحيط الهادئ، أو يمكنك ترقية الخطة عبر لوحة تحكم Firebase.'
                : 'تعذر إكمال العملية السحابية الحالية بسبب قيود الصلاحيات أو الاتصال. يمكنك إعادة تحميل التطبيق للمتابعة.'}
            </p>
            {this.state.isQuotaError && (
              <div className="bg-gray-950 border border-gray-800 rounded-xl p-3 text-[11px] text-emerald-300 break-all select-all" dir="ltr">
                {FIREBASE_CONSOLE_UPGRADE_URL}
              </div>
            )}
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-2 transition"
            >
              <RefreshCw className="w-4 h-4" /> إعادة تشغيل التطبيق
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
