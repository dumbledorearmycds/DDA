      // ══ PWA SERVICE WORKER REGISTRATION ══
      window.forceHardRefresh = async function () {
        try {
          if ('serviceWorker' in navigator) {
            const registrations = await navigator.serviceWorker.getRegistrations();
            for (const reg of registrations) {
              await reg.unregister();
            }
          }
          if ('caches' in window) {
            const keys = await caches.keys();
            for (const key of keys) {
              await caches.delete(key);
            }
          }
        } catch (e) {}
        window.location.href = window.location.pathname + '?forceUpdate=' + Date.now();
      };

      // ══ SILENT BACKGROUND APP UPDATE LOGIC ══
      window._swUpdatePending = false;
      window._swUpdateDismissedToBanner = false;
      window._swReloading = false;

      let _silentUpdateRetryTimer = null;
      let _lastSwInputAt = 0;

      window.addEventListener('input', () => { _lastSwInputAt = Date.now(); }, { passive: true });
      window.addEventListener('keydown', () => { _lastSwInputAt = Date.now(); }, { passive: true });

      function isBeforeDoorOpened() {
        if (!window._doorOpened) return true;
        const doorIntro = document.getElementById("magicDoorIntro");
        return !!(doorIntro && !doorIntro.classList.contains("ch-gone") && !doorIntro.classList.contains("is-hidden") && doorIntro.style.display !== "none");
      }
      window.isBeforeDoorOpened = isBeforeDoorOpened;

      function _hasActiveInputOrUnsavedChanges() {
        try {
          if (Date.now() - _lastSwInputAt < 5000) return true;
          const active = document.activeElement;
          if (active) {
            const tag = (active.tagName || '').toLowerCase();
            if (tag === 'textarea' || active.isContentEditable) return true;
            if (tag === 'input') {
              const type = (active.type || 'text').toLowerCase();
              const nonTextTypes = ['button', 'submit', 'reset', 'checkbox', 'radio', 'image', 'file', 'range', 'color'];
              if (!nonTextTypes.includes(type)) return true;
            }
          }
          const inputs = document.querySelectorAll('input, textarea');
          for (const el of inputs) {
            const tag = el.tagName.toLowerCase();
            const type = (el.type || 'text').toLowerCase();
            if (tag === 'textarea') {
              if (el.value !== el.defaultValue && (el.value || '').trim().length > 0) return true;
            } else if (tag === 'input') {
              const isTextual = ['text', 'search', 'email', 'password', 'tel', 'url', 'number'].includes(type);
              if (isTextual && el.value !== el.defaultValue && (el.value || '').trim().length > 0) return true;
            }
          }
        } catch (e) {}
        return false;
      }

      function isBusyWithGameOrTransaction() {
        try {
          if (window._isLoginInProgress || window._isSwitchingAccount) return true;
          const srs = document.getElementById("sessionRestoreScreen");
          if (srs && srs.style.display !== "none") return true;

          // 1. Wheel is spinning
          if (window.wheelSpinning) return true;
          if (
            window.spinWheelController &&
            typeof window.spinWheelController.isSpinning === "function" &&
            window.spinWheelController.isSpinning()
          ) {
            return true;
          }

          // 2. Active game / event rooms
          const bodyClasses = document.body ? document.body.classList : null;
          if (
            bodyClasses &&
            (
              bodyClasses.contains("pr-room-active") ||
              bodyClasses.contains("spin-room-active") ||
              bodyClasses.contains("aerial-room-active") ||
              bodyClasses.contains("cb-room-active") ||
              bodyClasses.contains("jj-room-active")
            )
          ) {
            return true;
          }

          // 3. Pending uncommitted transactions or Firestore saves in flight
          if (
            typeof window.hasPendingTransactions === "function" &&
            window.hasPendingTransactions()
          ) {
            return true;
          }
          if (window._isSaveInProgress) return true;

          // 4. Any active modal/overlay open
          const openModal = document.querySelector(
            ".spin-win-overlay.show, .pr-result-overlay.show, .jackpot-overlay.show, .overlay.show, .welcome-modal-overlay.show"
          );
          if (openModal) return true;

          // 5. Active multiplayer room
          if (window._cbInRoom || window._currentRoomId || window.jjRoomId || window.jpRoomId) return true;

          // 6. Active user typing or unsaved input
          if (_hasActiveInputOrUnsavedChanges()) return true;
        } catch (e) {}
        return false;
      }

      window.executeAppUpdateReload = async function (e) {
        if (e && typeof e.stopPropagation === "function") e.stopPropagation();
        if (window._swReloading) return;
        window._swReloading = true;
        if (_silentUpdateRetryTimer) {
          clearInterval(_silentUpdateRetryTimer);
          _silentUpdateRetryTimer = null;
        }

        try {
          if ("serviceWorker" in navigator) {
            const reg = await navigator.serviceWorker.getRegistration();
            if (reg && reg.waiting) {
              reg.waiting.postMessage({ type: "SKIP_WAITING" });
            }
          }
        } catch (err) {}

        setTimeout(() => {
          window.location.reload();
        }, 80);
      };

      window.trySilentBackgroundUpdate = function () {
        window._swUpdatePending = true;
        if (window._swReloading) return;
        if (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1") {
          return;
        }

        if (isBeforeDoorOpened()) {
          window.executeAppUpdateReload();
          return;
        }

        const lobby = document.getElementById("lobbyScreen");
        const srs = document.getElementById("sessionRestoreScreen");
        const isLobbyVisible = lobby && lobby.style.display !== "none" && !window._progressLoaded;
        if (isLobbyVisible && (!srs || srs.style.display === "none")) {
          window.executeAppUpdateReload();
          return;
        }

        if (!isBusyWithGameOrTransaction()) {
          window.executeAppUpdateReload();
          return;
        }

        // Defer silently until the player finishes their current game/transaction/input
        if (!_silentUpdateRetryTimer) {
          _silentUpdateRetryTimer = setInterval(() => {
            if (!window._swUpdatePending || window._swReloading) {
              clearInterval(_silentUpdateRetryTimer);
              _silentUpdateRetryTimer = null;
              return;
            }
            if (document.visibilityState === 'visible' && !isBusyWithGameOrTransaction()) {
              window.executeAppUpdateReload();
            }
          }, 4000);
        }
      };

      // Safe no-op / silent aliases (never show any update modal or top banner)
      window.showAppUpdatePrompt = function () {
        window.trySilentBackgroundUpdate();
      };
      window.openAppUpdateModal = function () {};
      window.dismissAppUpdateToBanner = function (e) {
        if (e && typeof e.stopPropagation === "function") e.stopPropagation();
      };
      window.handleAppUpdateTopBannerClick = function () {};

      if ('serviceWorker' in navigator) {
        const wasControlled = !!navigator.serviceWorker.controller;
        navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then((reg) => {
          try { reg.update(); } catch (e) {}

          if (reg) {
            reg.addEventListener("updatefound", () => {
              const newWorker = reg.installing;
              if (!newWorker) return;
              newWorker.addEventListener("statechange", () => {
                if (newWorker.state === "installed" && navigator.serviceWorker.controller) {
                  window._swUpdatePending = true;
                  newWorker.postMessage({ type: "SKIP_WAITING" });
                  window.trySilentBackgroundUpdate();
                }
              });
            });

            if (reg.waiting && navigator.serviceWorker.controller) {
              window._swUpdatePending = true;
              reg.waiting.postMessage({ type: "SKIP_WAITING" });
              window.trySilentBackgroundUpdate();
            }
          }
        });

        navigator.serviceWorker.addEventListener('message', (event) => {
          if (!event.data) return;
          if (event.data.type === 'SW_ACTIVATED_FORCE_RELOAD' || event.data.type === 'SW_SILENT_UPDATE_READY') {
            window.trySilentBackgroundUpdate();
          }
        });

        navigator.serviceWorker.addEventListener('controllerchange', () => {
          if (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1") {
            return;
          }
          // If this is the initial registration claiming the fresh client, do not reload!
          if (!wasControlled) {
            console.log("[PWA SW] Service Worker claimed client on initial install. Skipping reload.");
            return;
          }

          window.trySilentBackgroundUpdate();
        });
      }

      // ══ PWA INSTALL BANNER LOGIC ══
      const isStandalone =
        window.matchMedia('(display-mode: standalone)').matches ||
        window.navigator.standalone === true;

      const installBtn = document.getElementById('install-btn');
      let savedPrompt = null;

      if (!isStandalone && installBtn) {
        const isIOS =
          /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
          (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

        if (isIOS) {
          // iOS (Safari): show install button immediately if not in standalone mode
          installBtn.style.display = 'block';
          installBtn.addEventListener('click', () => {
            alert("To install, tap the Share button and select 'Add to Home Screen'.");
          });
        } else {
          // Android / Chrome
          window.addEventListener('beforeinstallprompt', (event) => {
            event.preventDefault();
            savedPrompt = event;
            installBtn.style.display = 'block';
          });

          installBtn.addEventListener('click', async () => {
            if (!savedPrompt) return;
            savedPrompt.prompt();
            const choice = await savedPrompt.userChoice;
            if (choice && choice.outcome === 'accepted') {
              installBtn.style.display = 'none';
              savedPrompt = null;
            }
          });

          window.addEventListener('appinstalled', () => {
            installBtn.style.display = 'none';
            savedPrompt = null;
          });
        }
      }

      // ══ AUTO-REFRESH ON TAB VISIBILITY (BACKGROUND TAB CACHE FIX) ══
      (function initVisibilityAutoRefresh() {
        let wasHidden = false;
        let _lastSwVisibilityCheck = 0;

        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'hidden') {
            wasHidden = true;
          } else if (document.visibilityState === 'visible') {
            // Only act if tab genuinely transitioned from background (never on initial load)
            if (!wasHidden) return;
            wasHidden = false;

            if (window._swUpdatePending && !window._swReloading && typeof window.trySilentBackgroundUpdate === "function") {
              window.trySilentBackgroundUpdate();
            }

            // Throttle service worker update checks on rapid app-switching (minimum 60s between checks)
            const now = Date.now();
            if (now - _lastSwVisibilityCheck > 60000) {
              _lastSwVisibilityCheck = now;
              if ('serviceWorker' in navigator) {
                navigator.serviceWorker.getRegistration().then((reg) => {
                  if (reg) reg.update();
                }).catch(() => {});
              }
            }
          }
        });
      })();
