import { RouteRecordRaw } from 'vue-router';
import { userRoutes } from '@router/user';
import { adminRoutes } from '@router/admin';
import { authRoutes } from '@router/auth';
import { isDesktopTest, isWeb } from 'src/platform/runtime';

const redirectToUser = { redirect: { name: 'user' } };
const popupMeta = isWeb ? { meta: { auth: true, access: ['user', 'admin'] } } : {};

const routes: RouteRecordRaw[] = [
  {
    path: '/popup/mini-graph',
    name: 'mini_graph_popup',
    ...popupMeta,
    component: () => import('src/components/mini-graph/MiniGraphPopup.vue'),
  },
  // Hors de la coquille de l'application, et sur le web seulement.
  ...(isWeb ? [{
    path: '/connect',
    name: 'mcp_connect',
    ...popupMeta,
    component: () => import('pages/connect/Index.vue'),
  }, {
    path: '/ai-file/:id',
    name: 'mcp_file',
    ...popupMeta,
    component: () => import('pages/ai-file/Index.vue'),
  }] : []),
  {
    path: '/',
    name: 'root',
    ...(isWeb ? redirectToUser : {}),
    component: () => import('pages/Index.vue'),
    children: [
      {
        path: 'gateway',
        name: 'gateway',
        component: () => import('pages/gateway/Index.vue'),
        redirect: { name: isWeb ? 'user' : 'gateway_loading' },
        children: [
          {
            path: 'loading',
            name: 'gateway_loading',
            ...(isWeb
              ? redirectToUser
              : { component: () => import('pages/gateway/Loading.vue') }),
          },
          {
            path: 'choose-version',
            name: 'gateway_choose-version',
            ...(isWeb
              ? redirectToUser
              : { component: () => import('pages/gateway/ChooseVersion.vue') }),
          },
          {
            path: 'activate-pro',
            name: 'gateway_activate-pro',
            ...(isWeb
              ? redirectToUser
              : isDesktopTest
                ? { redirect: { name: 'gateway_choose-version' } }
                : { component: () => import('pages/gateway/ActivatePro.vue') }),
          },
        ],
      },
      ...(isWeb ? [] : adminRoutes),
      ...userRoutes,
      ...authRoutes,
      {
        path: 'popup/:component',
        name: 'popup',
        ...popupMeta,
        component: () => import('pages/userspace/observation/PopupView.vue'),
        props: true,
      },
    ],
  },
  // Always leave this as last one,
  // but you can also remove it
  {
    path: '/:catchAll(.*)*',
    component: () => import('pages/ErrorNotFound.vue'),
  },
];

export default routes;
