import { RouteRecordRaw } from 'vue-router';

import { isDesktopTest, isWeb } from 'src/platform/runtime';

async function requireProject() {
  const { current } = await import('src/composables/use-projects/data');
  return current.value ? true : { name: 'user_home' };
}

const meta = { auth: true, access: ['user', 'admin'] };

export const userRoutes: RouteRecordRaw[] = [
  {
    path: 'userspace',
    name: 'user',
    meta,
    component: () => import('src/pages/userspace/Index.vue'),
    redirect: { name: 'user_home' },
    children: [
      {
        path: 'home',
        name: 'user_home',
        component: () => import('pages/userspace/home/Index.vue'),
      },
      {
        path: 'protocol',
        name: 'user_protocol',
        component: () => import('pages/userspace/protocol/Index.vue'),
      },
      {
        path: 'observation',
        name: 'user_observation',
        component: () => import('pages/userspace/observation/Index.vue'),
      },
      {
        path: 'analyse',
        name: 'user_analyse',
        component: () => import('pages/userspace/analyse/Index.vue'),
      },
      {
        path: 'atelier',
        name: 'user_atelier',
        component: () => import('pages/userspace/atelier/Index.vue'),
      },
      {
        path: 'statistics',
        name: 'user_statistics',
        component: () => import('pages/userspace/statistics/Index.vue'),
      },
      {
        path: 'project/protocol',
        name: 'project_protocol',
        component: () => import('src/pages/userspace/project/Protocol.vue'),
        beforeEnter: requireProject,
      },
      {
        path: 'project/groups',
        name: 'project_groups',
        component: () => import('src/pages/userspace/project/arrange/Groups.vue'),
        beforeEnter: requireProject,
      },
      {
        path: 'project/compare',
        name: 'project_compare',
        component: () => import('src/pages/userspace/project/compare/Compare.vue'),
        beforeEnter: requireProject,
      },
      {
        path: 'project/statistics',
        name: 'project_statistics',
        component: () => import('src/pages/userspace/project/Statistics.vue'),
        beforeEnter: requireProject,
      },
      {
        path: 'project/graph',
        redirect: { name: 'project_compare' },
      },
      {
        path: 'project/chronicles',
        redirect: { name: 'project_groups' },
      },
      {
        path: 'license',
        name: 'user_license',
        ...(isWeb || isDesktopTest
          ? { redirect: { name: 'user_home' } }
          : { component: () => import('pages/userspace/license/Index.vue') }),
      },
    ],
  },
];
