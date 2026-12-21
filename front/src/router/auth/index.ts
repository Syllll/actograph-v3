import { RouterView, RouteRecordRaw } from 'vue-router';

import { isWeb } from 'src/platform/runtime';
import { siteUrl } from 'src/platform/site';

function siteRedirect(path: 'get' | 'auth/login') {
  return () => {
    const url = siteUrl(path);
    if (!url) return { name: 'auth_login' };
    window.location.replace(url);
    return false as const;
  };
}

const meta = { auth: false };

export const authRoutes: RouteRecordRaw[] = [
  {
    path: 'auth',
    name: 'auth',
    meta,
    component: isWeb ? RouterView : () => import('src/pages/auth/Index.vue'),
    redirect: { name: 'auth_login' },
    children: [
      {
        path: 'login',
        name: 'auth_login',
        props: true,
        meta,
        component: isWeb
          ? () => import('src/pages/auth/login/WebLogin.vue')
          : () => import('src/pages/auth/login/Index.vue'),
      },
      ...(isWeb ? [{
        path: 'privacy',
        name: 'web_privacy',
        component: () => import('src/pages/auth/WebPrivacy.vue'),
      }] : []),
      {
        path: 'register',
        name: 'auth_register',
        props: true,
        meta,
        ...(isWeb
          ? { beforeEnter: siteRedirect('get'), component: () => import('src/pages/auth/login/WebLogin.vue') }
          : { component: () => import('src/pages/auth/register/Index.vue') }),
      },
      {
        path: 'resetPwd',
        name: 'auth_resetPwd',
        props: true,
        meta,
        ...(isWeb
          ? { beforeEnter: siteRedirect('auth/login'), component: () => import('src/pages/auth/login/WebLogin.vue') }
          : { component: () => import('src/pages/auth/resetPassword/Index.vue') }),
      },
    ],
  },
];
