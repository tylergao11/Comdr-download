import HypergraphPanel from "../components/HypergraphPanel";

interface Props {
  mounted: boolean;
}

export default function GraphPage({ mounted }: Props) {
  return mounted ? <HypergraphPanel /> : null;
}
