import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
  scope?: 'app' | 'window';
  moduleName?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  retryNonce: number;
}

/**
 * Isola falhas de renderização React para impedir tela branca no OPNServer.
 * - `scope="app"`: protege toda a aplicação (fallback global).
 * - `scope="window"`: isola falhas dentro de uma janela/módulo específico sem derrubar o desktop.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
    retryNonce: 0,
  };

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      errorMessage: error?.message || 'Erro inesperado ao renderizar o componente.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    const label = this.props.moduleName || (this.props.scope === 'app' ? 'OPNServer' : 'Módulo');
    console.error(`[ErrorBoundary:${label}]`, error, info.componentStack);
  }

  private handleRetry = (): void => {
    this.setState((prev) => ({
      hasError: false,
      errorMessage: '',
      retryNonce: prev.retryNonce + 1,
    }));
  };

  private handleReloadPage = (): void => {
    window.location.reload();
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return <div key={this.state.retryNonce} style={{ display: 'contents' }}>{this.props.children}</div>;
    }

    const isAppScope = this.props.scope === 'app';
    const title = isAppScope
      ? 'Ocorreu uma falha inesperada na interface do OPNServer'
      : `Falha ao renderizar ${this.props.moduleName || 'este módulo'}`;

    return (
      <div
        role="alert"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: '100%',
          height: isAppScope ? '100vh' : '100%',
          minHeight: isAppScope ? '100vh' : '220px',
          backgroundColor: '#f0f0f0',
          padding: '20px',
          boxSizing: 'border-box',
          fontFamily: "'Segoe UI', system-ui, -apple-system, sans-serif",
          color: '#111827',
        }}
      >
        <div
          style={{
            width: 'min(420px, 100%)',
            backgroundColor: '#ffffff',
            border: '1px solid #8f8f8f',
            boxShadow: '0 8px 24px rgba(0, 0, 0, 0.14)',
            padding: '16px',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          <div style={{ fontSize: '13px', fontWeight: 600, color: '#991b1b' }}>
            {title}
          </div>
          <div style={{ fontSize: '12px', color: '#374151', lineHeight: 1.45 }}>
            {isAppScope
              ? 'Um erro de interface impediu a exibição do painel. Você pode tentar recuperar o estado atual ou recarregar a página.'
              : 'Este módulo encontrou um erro isolado. As demais janelas do OPNServer continuam funcionando normalmente.'}
          </div>
          {this.state.errorMessage && (
            <div
              style={{
                fontSize: '11px',
                color: '#4b5563',
                backgroundColor: '#f5f5f5',
                border: '1px solid #d9d9d9',
                padding: '6px 8px',
                wordBreak: 'break-word',
              }}
            >
              {this.state.errorMessage}
            </div>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '4px' }}>
            <button
              type="button"
              onClick={this.handleRetry}
              style={{
                minWidth: '110px',
                height: '24px',
                padding: '0 12px',
                fontSize: '12px',
                backgroundColor: '#e1e1e1',
                border: '1px solid #adadad',
                borderRadius: '2px',
                color: '#111827',
                cursor: 'pointer',
              }}
            >
              {isAppScope ? 'Tentar novamente' : 'Recarregar módulo'}
            </button>
            {isAppScope && (
              <button
                type="button"
                onClick={this.handleReloadPage}
                style={{
                  minWidth: '110px',
                  height: '24px',
                  padding: '0 12px',
                  fontSize: '12px',
                  backgroundColor: '#e1e1e1',
                  border: '1px solid #adadad',
                  borderRadius: '2px',
                  color: '#111827',
                  cursor: 'pointer',
                }}
              >
                Recarregar página
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
}
