import { Component } from "react";
import { InlineNotice } from "@faako/ui";
import Button from "./ActionButton.jsx";

// Sections load on demand. A deployment changeover, a dropped connection or an
// expired Access sign-in can stop one loading; without a boundary React removes
// the whole workspace. Browsers may remember a failed module until the page is
// reloaded, so reloading is the recovery. It is never automatic: the page may
// hold unsaved edits.
export default class LoadBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  // Moving to another section clears the message without remounting healthy ones.
  componentDidUpdate(previous) {
    if (this.state.failed && previous.resetKey !== this.props.resetKey) this.setState({ failed: false });
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return <div role="alert">
      <InlineNotice tone="danger" title={this.props.title || "This page didn’t load"} message={this.props.message || "Reload to try again. You may be asked to sign in."}/>
      {!this.props.message && <Button type="button" variant="primary" icon="refresh" onClick={() => window.location.reload()}>Reload</Button>}
    </div>;
  }
}
