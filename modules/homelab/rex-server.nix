{inputs, ...}: {
  # Rex server as a system service, reached over its own built-in Tailscale
  # node instead of the host's tailscaled. The node is a separate device,
  # rex-<hostname>, tagged tag:rex, so the tailnet policy gives Rex its own
  # ACLs apart from the host's tags. Rex serves only HTTPS there, which needs
  # MagicDNS and HTTPS certificates on in the tailnet.
  #
  # The host sets services.rex.tailscale.authKeyFile to a one-time auth key
  # allowed to grant tag:rex. Rex uses it only to enroll; the node's identity
  # then lives under /var/lib/rex/tsnet/<hostname>.
  den.aspects.rex-server.nixos = {config, ...}: {
    imports = [inputs.rex.nixosModules.default];

    services.rex = {
      enable = true;

      # Sessions run as the admin user, so a Rex terminal is the same as an
      # SSH login. Only that user may use the local socket.
      user = "ops";
      group = "users";
      socketMode = "0600";

      tailscale = {
        enable = true;
        hostname = "rex-${config.networking.hostName}";
        advertiseTags = ["tag:rex"];
        # A tagged node has no owner, so the tailnet policy decides who gets in.
        allowTailnetMembers = true;
      };
    };

    # The rex client looks for a personal server under XDG_RUNTIME_DIR and
    # would start one; point login shells at the system server instead.
    environment.variables.REX_SERVER = "unix:///run/rex/server.sock";
  };
}
