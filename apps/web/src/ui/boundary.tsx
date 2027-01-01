import { Component, type ReactNode } from 'react';

interface Props {
  name: string;
  failed: (again: () => void) => ReactNode;
  children: ReactNode;
}
export class Boundary extends Component<Props, { broken: boolean }> {
  override state = { broken: false };
  static getDerivedStateFromError() {
    return { broken: true };
  }
  override componentDidCatch(error: Error) {
    console.error(`${this.props.name} failed`, error);
  }
  again = () => this.setState({ broken: false });
  override render() {
    return this.state.broken ? this.props.failed(this.again) : this.props.children;
  }
}
