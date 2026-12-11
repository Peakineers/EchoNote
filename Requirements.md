npm install
npm start

npm install --save-dev electron-builder
npm run dist

npm install @capacitor/core @capacitor/android
npm install -D @capacitor/cli

npm run android

android/gradle.properties
org.gradle.java.home=C:/Program Files/Android/Android Studio/jbr

# Para cerrar el daemon
cd android
.\gradlew --stop
cd ..