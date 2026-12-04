import { div, View } from "gpui-kit";
import { theme } from "herdr";

export default class Sheepdog extends View {
  render() {
    const t = theme();
    return div().size_full().p(10).text_size(13).text_color(t.muted).child("Sheepdog");
  }
}
