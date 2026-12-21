import { api } from 'src/../lib-improba/boot/axios';
import axios from 'axios';
import { isWeb } from 'src/platform/runtime';
import { siteUrl } from 'src/platform/site';
import httpUtils from '../utils/http.utils';

export default {
  async login(login: string, password: string): Promise<any> {
    const input = {
      username: login,
      password: password,
    };

    if (isWeb) {
      const baseURL = process.env.SITE_API_URL;
      if (!baseURL) throw new Error('Missing site API URL');
      // Keep site credentials and token away from application interceptors.
      const site = await axios.post('/auth/login', input, { baseURL, timeout: 15_000 });
      const siteToken = site.data?.token;
      if (typeof siteToken !== 'string' || !siteToken) throw new Error('Missing site token');
      const session = await api().post('/security/web/session', { siteToken });
      if (typeof session.data?.token !== 'string' || !session.data.token) {
        throw new Error('Missing session token');
      }
      return session.data;
    }

    const response = await api().post('/auth-jwt/login', input);

    return response.data;
  },

  async refreshToken(token: string) {
    const response = await api().post('/auth-jwt/refreshToken', {
      token,
    });

    return response.data;
  },

  async revokeWebSession(token: string) {
    await axios.delete('/security/web/session', {
      baseURL: httpUtils.apiUrl(),
      headers: { Authorization: 'Bearer ' + token },
      timeout: 5000,
    });
  },

  logout() {
    const apiUrl = httpUtils.apiUrl();
    window.location.href = `${apiUrl}`;
  },

  async create(username: string, password: string) {
    const input = {
      username,
      password,
    };
    const response = await api().post('/auth-jwt/register', input);

    return response.data;
  },

  async forgotPassword(username: string) {
    if (isWeb) {
      // The site's reset-password form expects an email token. Recovery starts on login.
      const url = siteUrl('auth/login');
      if (url) window.location.assign(url);
      return;
    }
    const resetPasswordPath =
      process.env.VUE_ROUTER_MODE === 'history'
        ? '/auth/resetPwd'
        : '/#/auth/resetPwd';
    const resetPasswordUrl = `${window.location.origin}${resetPasswordPath}`;

    const response = await api().post('/auth-jwt/password-forgot', {
      username,
      resetPasswordUrl,
    });

    return response.data;
  },

  async resetPassword(token: string, password: string) {
    const response = await api().post('/auth-jwt/recuperation', {
      token,
      password,
    });

    return response.data;
  },
};
