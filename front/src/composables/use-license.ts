import { ILicense } from '@services/security/interface';
import { reactive, computed } from 'vue';

const sharedState = reactive({
  webLicenseUnavailable: false,
  type: null as 'student' | 'license' | null,
  license: null as ILicense | null,
});

let webExpiry: ReturnType<typeof setTimeout> | undefined;
const isStudentAccess = computed(() => sharedState.type === 'student');
const isProfessionalAccess = computed(() => sharedState.type === 'license');

export const useLicense = () => {
  const methods = {
    setLicense(license: ILicense) {
      sharedState.license = license;
      sharedState.type = 'license';
    },
    setWebAccess(remainingMs?: number | null) {
      clearTimeout(webExpiry);
      sharedState.license = null;
      sharedState.type = 'student';
      sharedState.webLicenseUnavailable = remainingMs == null;
      if (typeof remainingMs !== 'number' || !Number.isSafeInteger(remainingMs)
        || remainingMs <= 0 || remainingMs > 86_400_000) return;
      sharedState.type = 'license';
      webExpiry = setTimeout(() => {
        sharedState.type = 'student';
      }, remainingMs);
    },
    setStudentAccess() {
      sharedState.license = null;
      sharedState.type = 'student';
    },
    clearAccess() {
      clearTimeout(webExpiry);
      sharedState.webLicenseUnavailable = false;
      sharedState.license = null;
      sharedState.type = null;
    },
  };

  return {
    sharedState,
    methods,
    isStudentAccess,
    isProfessionalAccess,
  };
};
