{
  den.aspects.traefik = {
    nixos = {
      config,
      traefik,
      lib,
      ...
    }: let
      routes = lib.foldl' lib.recursiveUpdate {} traefik;
    in {
      sops.secrets.cloudflare_api_token.owner = "traefik";

      sops.templates."traefik-env".content = ''
        CLOUDFLARE_DNS_API_TOKEN=${config.sops.placeholder.cloudflare_api_token}
      '';

      systemd.services.traefik.serviceConfig.EnvironmentFile = [
        config.sops.templates."traefik-env".path
      ];

      services.traefik = {
        enable = true;
        dataDir = "/var/lib/traefik";

        staticConfigOptions = {
          global = {
            checkNewVersion = false;
            sendAnonymousUsage = false;
          };

          log = {
            level = "INFO";
            filePath = "/var/lib/traefik/traefik.log";
            format = "json";
          };

          accessLog = {
            filePath = "/var/lib/traefik/access.log";
            format = "json";
          };

          api = {
            dashboard = true;
            insecure = false;
            disableDashboardAd = true;
          };

          entryPoints = {
            web = {
              address = ":80";
              http.redirections.entryPoint = {
                to = "websecure";
                scheme = "https";
              };
            };

            websecure = {
              address = ":443";
              http.tls.certResolver = "cloudflare";
              # The default readTimeout (60s) kills large uploads, e.g. attic pushes.
              transport.respondingTimeouts.readTimeout = "0s";
            };
          };

          certificatesResolvers.cloudflare.acme = {
            email = "info@lorenzorapetti.com";
            storage = "/var/lib/traefik/acme.json";
            keyType = "EC256";
            dnsChallenge = {
              provider = "cloudflare";
              resolvers = [
                "1.1.1.1:53"
                "8.8.8.8:53"
              ];
            };
          };
        };

        dynamicConfigOptions.http = {
          routers =
            lib.mapAttrs (name: route:
              {
                entryPoints = ["web" "websecure"];
                inherit (route) rule;
                service = name;
              }
              // lib.optionalAttrs (route ? middlewares) {
                inherit (route) middlewares;
              })
            routes
            // {
              traefik = {
                entryPoints = ["web" "websecure"];
                service = "api@internal";
                rule = "Host(`traefik.home.lorenzolab.com`)";
                middlewares = ["local-only"];
              };
            };

          # Only serve to the LAN and the tailnet. Used by the dashboard (no
          # auth of its own) and routes that set `middlewares = ["local-only"]`.
          middlewares.local-only.ipAllowList.sourceRange = [
            "127.0.0.1/32"
            "10.0.0.0/16"
            "100.64.0.0/10"
          ];

          services =
            lib.mapAttrs (name: route: {
              loadBalancer =
                {servers = [{inherit (route) url;}];}
                // lib.optionalAttrs (route ? serverName) {
                  serversTransport = name;
                };
            })
            routes;

          # HTTPS backends addressed by IP whose certificate is issued for a
          # hostname: verify the certificate against `serverName` instead.
          serversTransports =
            lib.mapAttrs (_name: route: {inherit (route) serverName;})
            (lib.filterAttrs (_name: route: route ? serverName) routes);
        };
      };
    };

    firewall = {
      ports.tcp = [80 443];
    };

    traefik = {
      jetkvm = {
        rule = "Host(`jetkvm.home.lorenzolab.com`)";
        url = "http://10.0.0.86";
      };

      pikvm = {
        rule = "Host(`pikvm.home.lorenzolab.com`)";
        url = "http://10.0.0.70";
      };

      jellyfin = {
        rule = "Host(`media.lorenzorapetti.com`)";
        url = "http://10.0.1.10:8096";
      };

      hecate = {
        rule = "Host(`hecate.pve.lorenzolab.com`)";
        url = "https://10.0.10.1:8006";
        # Proxmox has a Let's Encrypt certificate for this name (ACME DNS
        # challenge), while the name itself resolves to Traefik.
        serverName = "hecate.pve.lorenzolab.com";
        middlewares = ["local-only"];
      };

      persephone = {
        rule = "Host(`persephone.pve.lorenzolab.com`)";
        url = "https://10.0.10.2:8006";
        # Proxmox has a Let's Encrypt certificate for this name (ACME DNS
        # challenge), while the name itself resolves to Traefik.
        serverName = "persephone.pve.lorenzolab.com";
        middlewares = ["local-only"];
      };

      megaera = {
        rule = "Host(`megaera.pve.lorenzolab.com`)";
        url = "https://10.0.20.1:8006";
        # Proxmox has a Let's Encrypt certificate for this name (ACME DNS
        # challenge), while the name itself resolves to Traefik.
        serverName = "megaera.pve.lorenzolab.com";
        middlewares = ["local-only"];
      };

      alecto = {
        rule = "Host(`alecto.pve.lorenzolab.com`)";
        url = "https://10.0.20.2:8006";
        # Proxmox has a Let's Encrypt certificate for this name (ACME DNS
        # challenge), while the name itself resolves to Traefik.
        serverName = "alecto.pve.lorenzolab.com";
        middlewares = ["local-only"];
      };

      tisiphone = {
        rule = "Host(`tisiphone.pve.lorenzolab.com`)";
        url = "https://10.0.20.3:8006";
        # Proxmox has a Let's Encrypt certificate for this name (ACME DNS
        # challenge), while the name itself resolves to Traefik.
        serverName = "tisiphone.pve.lorenzolab.com";
        middlewares = ["local-only"];
      };
    };
  };
}
