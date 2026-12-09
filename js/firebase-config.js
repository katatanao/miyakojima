'use strict';

// Firebaseの本番設定と利用者の許可リストを確認してから有効にする。
const journalFirebaseEnabled = false;

// Firebase コンソールのウェブアプリ設定。データへのアクセスは Database Rules で制御する。
const journalFirebaseConfig = {
  apiKey: 'AIzaSyDVPtaCFIKxryUXJ-RN1HQVMCTDW0nhD-s',
  authDomain: 'miyakojima-journal.firebaseapp.com',
  databaseURL: 'https://miyakojima-journal-default-rtdb.asia-southeast1.firebasedatabase.app',
  projectId: 'miyakojima-journal',
  appId: '1:651280567445:web:b50e068790a14bd7021f9c'
};
