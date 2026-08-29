import React from 'react';
import ReactDOM from 'react-dom/client';
import { ConfigProvider, App as AntApp, theme } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import App from './App';
import { CookieProvider } from './context/CookieContext';
import 'antd/dist/reset.css';
import './styles/tech.css';

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(
  <React.StrictMode>
    <ConfigProvider
      locale={zhCN}
      theme={{
        algorithm: theme.darkAlgorithm,
        token: {
          colorPrimary: '#00f0ff',
          colorBgContainer: 'rgba(19, 26, 46, 0.85)',
          colorBgElevated: 'rgba(19, 26, 46, 0.95)',
          colorBgLayout: 'transparent',
          colorText: '#d6e4ff',
          colorTextSecondary: '#7a8ba8',
          colorBorder: 'rgba(0, 240, 255, 0.18)',
          borderRadius: 4,
          fontFamily:
            "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
        },
      }}
    >
      <AntApp>
        <CookieProvider>
          <App />
        </CookieProvider>
      </AntApp>
    </ConfigProvider>
  </React.StrictMode>
);