package com.echonotes.app;

import android.os.Build;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import static androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_STRONG;
import static androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_WEAK;
import static androidx.biometric.BiometricManager.Authenticators.DEVICE_CREDENTIAL;

@CapacitorPlugin(name = "Biometric")
public class BiometricPlugin extends Plugin {

    // Android 11+: huella/cara o, si falla, PIN/patrón. Antes: solo biometría.
    private int authenticators() {
        return Build.VERSION.SDK_INT >= 30 ? (BIOMETRIC_STRONG | DEVICE_CREDENTIAL) : BIOMETRIC_WEAK;
    }

    @PluginMethod
    public void isAvailable(PluginCall call) {
        int result = BiometricManager.from(getContext()).canAuthenticate(authenticators());
        JSObject out = new JSObject();
        out.put("available", result == BiometricManager.BIOMETRIC_SUCCESS);
        out.put("code", result);
        call.resolve(out);
    }

    @PluginMethod
    public void authenticate(PluginCall call) {
        final String title = call.getString("title", "EchoNotes");
        final String cancel = call.getString("cancel", "Cancel");

        getActivity().runOnUiThread(() -> {
            BiometricPrompt prompt = new BiometricPrompt(
                getActivity(),
                ContextCompat.getMainExecutor(getContext()),
                new BiometricPrompt.AuthenticationCallback() {
                    @Override
                    public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                        call.resolve();
                    }

                    @Override
                    public void onAuthenticationError(int code, CharSequence message) {
                        call.reject(String.valueOf(message), String.valueOf(code));
                    }
                });

            BiometricPrompt.PromptInfo.Builder info = new BiometricPrompt.PromptInfo.Builder()
                .setTitle(title)
                .setAllowedAuthenticators(authenticators());
            // Con DEVICE_CREDENTIAL no se puede poner botón negativo
            if (Build.VERSION.SDK_INT < 30) info.setNegativeButtonText(cancel);

            prompt.authenticate(info.build());
        });
    }
}