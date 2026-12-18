{
  # Live systemd job tree on the boot/shutdown console (replaces a splash).
  den.aspects.boot.bootvine = {
    nixos = {
      services.bootvine.enable = true;
      # Keep pre-bootvine kernel messages to errors only.
      boot.consoleLogLevel = 3;
    };
  };
}
