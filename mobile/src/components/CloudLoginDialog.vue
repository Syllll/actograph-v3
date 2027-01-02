<template>
  <q-dialog ref="dialogRef" @hide="onDialogHide" persistent>
    <q-card class="cloud-login-dialog" style="min-width: 320px">
      <q-card-section class="bg-primary text-white">
        <div class="row items-center">
          <q-icon name="mdi-cloud" size="24px" class="q-mr-sm" />
          <div class="text-h6">{{ email ? 'Se reconnecter au cloud' : 'Connexion au cloud' }}</div>
        </div>
        <div class="text-caption q-mt-xs">actograph.io</div>
      </q-card-section>

      <q-card-section class="q-pt-md">
        <q-form @submit.prevent="methods.submit" class="column q-gutter-md">
          <q-input
            v-model="state.email"
            label="Email"
            type="email"
            outlined
            dense
            :autofocus="!email"
            :rules="[(val) => !!val || 'Email requis', (val) => isValidEmail(val) || 'Email invalide']"
            :disable="state.isLoading"
          >
            <template v-slot:prepend>
              <q-icon name="mdi-email" />
            </template>
          </q-input>

          <q-input
            v-model="state.password"
            label="Mot de passe"
            :type="state.showPassword ? 'text' : 'password'"
            outlined
            dense
            :autofocus="!!email"
            :rules="[(val) => !!val || 'Mot de passe requis']"
            :disable="state.isLoading"
          >
            <template v-slot:prepend>
              <q-icon name="mdi-lock" />
            </template>
            <template v-slot:append>
              <q-icon
                :name="state.showPassword ? 'mdi-eye-off' : 'mdi-eye'"
                class="cursor-pointer"
                @click="state.showPassword = !state.showPassword"
              />
            </template>
          </q-input>

          <q-banner v-if="state.error" class="bg-negative text-white" rounded dense>
            <template v-slot:avatar>
              <q-icon name="mdi-alert-circle" />
            </template>
            {{ state.error }}
          </q-banner>

          <div v-if="state.resetSentTo" class="text-body2" role="status">
            Si un compte existe pour {{ state.resetSentTo }}, un email vient de partir avec un lien pour
            choisir un nouveau mot de passe. Le lien est valable une heure. Revenez ensuite ici pour vous connecter.
          </div>
          <div v-else>
            <q-btn
              flat
              dense
              no-caps
              color="control"
              label="Mot de passe oublié ?"
              :loading="state.isRequestingReset"
              :disable="state.isLoading"
              @click="methods.requestPasswordReset"
            />
          </div>
        </q-form>
      </q-card-section>

      <q-card-actions align="right" class="q-px-md q-pb-md">
        <q-btn flat label="Annuler" color="muted" @click="onCancelClick" :disable="state.isLoading" />
        <q-btn
          color="primary"
          label="Se connecter"
          unelevated
          @click="methods.submit"
          :loading="state.isLoading"
          :disable="!state.email || !state.password"
        />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<script lang="ts">
import { defineComponent, reactive } from 'vue';
import { useDialogPluginComponent, useQuasar } from 'quasar';
import { useCloud } from '@composables/use-cloud';
import { actographAuthService } from '@services/actograph-auth.service';

export default defineComponent({
  name: 'CloudLoginDialog',
  props: {
    /** Adresse déjà connue, pour rouvrir une session expirée. */
    email: { type: String, default: '' },
  },
  emits: [...useDialogPluginComponent.emits],
  setup(props) {
    const { dialogRef, onDialogHide, onDialogOK, onDialogCancel } = useDialogPluginComponent();
    const $q = useQuasar();
    const cloud = useCloud();

    const state = reactive({
      email: props.email,
      password: '',
      showPassword: false,
      isLoading: false,
      error: null as string | null,
      isRequestingReset: false,
      resetSentTo: '',
    });

    const isValidEmail = (email: string): boolean => {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      return emailRegex.test(email);
    };

    const methods = {
      async requestPasswordReset() {
        const email = state.email.trim();
        state.error = null;
        if (!isValidEmail(email)) {
          state.error = 'Indiquez d’abord votre adresse email, puis touchez de nouveau « Mot de passe oublié ? ».';
          return;
        }

        state.isRequestingReset = true;
        try {
          const result = await actographAuthService.requestPasswordReset(email);
          if (result.success) {
            state.resetSentTo = email;
          } else {
            state.error = result.error ?? null;
          }
        } finally {
          state.isRequestingReset = false;
        }
      },

      async submit() {
        if (!state.email || !state.password) return;

        state.isLoading = true;
        state.error = null;

        try {
          const result = await cloud.methods.login(state.email, state.password);

          if (result.success) {
            if (result.sessionSaved === false) {
              $q.notify({
                type: 'warning',
                message: 'Connexion non mémorisée',
                caption: 'Vous êtes connecté, mais ce téléphone n’a pas pu garder votre session. Votre mot de passe vous sera redemandé dans quelques heures.',
                timeout: 8000,
              });
            }
            onDialogOK();
          } else {
            state.error = result.error || 'Identifiants invalides';
          }
        } catch (error) {
          state.error = 'Erreur de connexion. Vérifiez votre connexion internet.';
        } finally {
          state.isLoading = false;
        }
      },
    };

    const onCancelClick = () => {
      onDialogCancel();
    };

    return {
      dialogRef,
      onDialogHide,
      onCancelClick,
      state,
      methods,
      isValidEmail,
    };
  },
});
</script>

<style scoped lang="scss">
.cloud-login-dialog {
  border-radius: 12px;
  overflow: hidden;
}
</style>
