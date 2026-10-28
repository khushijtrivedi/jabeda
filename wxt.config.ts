import { defineConfig } from 'wxt';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: 'Jabeda',
    description: 'The journal of every job you applied to',
    permissions: ['sidePanel', 'identity', 'storage', 'alarms'],
    action: {},
    key: 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAxdyaHFs31gFm7yUsz7TXE3ei2BJr2aI1XHzqVefQccSAafz2R+QlNhv3BmqcavQf52w2T30kUM4lxBNcWDroiOieYQmUMLzCdhWxapqfbYT4UauPfwAZ3ZyCMEc+ctbgYjEonrLge06bD8Z2MoWJx0NgPA29Qhc/O+plp6eAr4suWP6zZpcGRyt0EoiPiST4j1z/9hyzDRzA2Dn2UcvTbXeMClrOQHkP7xUl2/G/EU+wWNV8AB/tLv9N5ZR/k1ScMMNH2M3cf/efZXl42fsSj8d/jgecV+CHdiOQ4s2p5rx6SC4J6e1B76+qztHxD2QUypEX3qlYcclwXPVoz7uoiQIDAQAB',
    oauth2: {
      client_id: '39524058535-t2fkutonfluvrg5i4svhmtcum59v3078.apps.googleusercontent.com',
      scopes: [
        'openid',
        'email',
        'profile',
        'https://www.googleapis.com/auth/drive.file',
        'https://www.googleapis.com/auth/gmail.readonly',
      ],
    },
  },
  webExt: { disabled: true },
  vite: () => ({
    plugins: [tailwindcss()],
  }),
});