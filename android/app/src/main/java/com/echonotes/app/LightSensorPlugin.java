package com.echonotes.app;

import android.content.Context;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "LightSensor")
public class LightSensorPlugin extends Plugin implements SensorEventListener {

    private SensorManager manager;
    private Sensor sensor;
    private boolean wanted = false;     // el JS pidió escuchar
    private boolean registered = false; // el listener está activo ahora mismo

    private boolean ensureSensor() {
        if (sensor != null) return true;
        manager = (SensorManager) getContext().getSystemService(Context.SENSOR_SERVICE);
        if (manager != null) sensor = manager.getDefaultSensor(Sensor.TYPE_LIGHT);
        return sensor != null;
    }

    private void register() {
        if (registered || !ensureSensor()) return;
        manager.registerListener(this, sensor, SensorManager.SENSOR_DELAY_NORMAL);
        registered = true;
    }

    private void unregister() {
        if (!registered) return;
        manager.unregisterListener(this);
        registered = false;
    }

    @PluginMethod
    public void start(PluginCall call) {
        if (!ensureSensor()) {
            call.reject("No light sensor");
            return;
        }
        wanted = true;
        register();
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        wanted = false;
        unregister();
        call.resolve();
    }

    // Con la app en segundo plano se deja de leer (ahorra batería)
    @Override
    protected void handleOnPause() {
        unregister();
    }

    @Override
    protected void handleOnResume() {
        if (wanted) register();
    }

    @Override
    public void onSensorChanged(SensorEvent event) {
        JSObject data = new JSObject();
        data.put("lux", event.values[0]);
        notifyListeners("lux", data);
    }

    @Override
    public void onAccuracyChanged(Sensor sensor, int accuracy) { }
}