{
  den.aspects.hades.nixos = {pkgs, ...}: let
    # The stock ACP profile set gives the onboard HDA card's analog and HDMI/DP
    # outputs mutually exclusive profiles, so only one of the speakers and the
    # display can be a sink at a time. This set opens all of them in one
    # profile, so every output is always there to pick.
    profileSet = pkgs.writeText "hades-hda-profile-set.conf" ''
      [General]
      auto-profiles = no

      [Mapping analog-stereo]
      device-strings = front:%f
      channel-map = left,right
      paths-output = analog-output analog-output-lineout analog-output-speaker analog-output-headphones analog-output-headphones-2
      paths-input = analog-input-front-mic analog-input-rear-mic analog-input-internal-mic analog-input-dock-mic analog-input analog-input-mic analog-input-linein analog-input-aux analog-input-video analog-input-tvtuner analog-input-fm analog-input-mic-line analog-input-headphone-mic analog-input-headset-mic
      priority = 15

      [Mapping hdmi-stereo]
      description = Digital Stereo (HDMI)
      device-strings = hdmi:%f
      paths-output = hdmi-output-0
      channel-map = left,right
      priority = 9
      direction = output

      [Mapping hdmi-stereo-extra1]
      description = Digital Stereo (HDMI 2)
      device-strings = hdmi:%f,1
      paths-output = hdmi-output-1
      channel-map = left,right
      priority = 7
      direction = output

      [Mapping hdmi-stereo-extra2]
      description = Digital Stereo (HDMI 3)
      device-strings = hdmi:%f,2
      paths-output = hdmi-output-2
      channel-map = left,right
      priority = 7
      direction = output

      [Mapping hdmi-stereo-extra3]
      description = Digital Stereo (HDMI 4)
      device-strings = hdmi:%f,3
      paths-output = hdmi-output-3
      channel-map = left,right
      priority = 7
      direction = output

      [Profile output:analog-stereo+output:hdmi-stereo+input:analog-stereo]
      description = Speakers + HDMI/DP + Microphone
      output-mappings = analog-stereo hdmi-stereo hdmi-stereo-extra1 hdmi-stereo-extra2 hdmi-stereo-extra3
      input-mappings = analog-stereo
      priority = 100

      # Fallback in case the HDMI PCMs can't be opened.
      [Profile output:analog-stereo+input:analog-stereo]
      description = Speakers + Microphone
      output-mappings = analog-stereo
      input-mappings = analog-stereo
      priority = 50
    '';
  in {
    services.pipewire.wireplumber.extraConfig."60-hades-hdmi-and-speakers" = {
      "monitor.alsa.rules" = [
        {
          matches = [{"device.name" = "alsa_card.pci-0000_00_1f.3";}];
          actions.update-props."device.profile-set" = "${profileSet}";
        }
        # Prefer a connected display over the speakers as the default sink.
        # WirePlumber skips sinks whose port is unavailable when picking the
        # default, so it falls back to the speakers once the display is
        # unplugged.
        {
          matches = [{"node.name" = "~alsa_output.pci-0000_00_1f.3.hdmi-stereo.*";}];
          actions.update-props."priority.session" = 3000;
        }
      ];
    };
  };
}
