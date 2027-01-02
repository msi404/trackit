import Heading from "@atlaskit/heading";
import Lozenge from "@atlaskit/lozenge";
import Tabs, { Tab, TabPanel } from "@atlaskit/tabs";
import { SegmentedTabList } from "@/components/SegmentedTabList";
import { version } from "../../../src-tauri/tauri.conf.json";
import { KpiGuide } from "./KpiGuide";
import { PendingGuide, TimeGuide } from "./Metrics";
import { ModelGuide, PrivacyGuide } from "./Technology";
import { Walkthrough } from "./Walkthrough";
import "./about.css";

const topics = [
  { title: "How it works", Page: Walkthrough },
  { title: "Time & scope", Page: TimeGuide },
  { title: "Pending reasons", Page: PendingGuide },
  { title: "Local AI", Page: ModelGuide },
  { title: "KPI Center", Page: KpiGuide },
  { title: "Privacy", Page: PrivacyGuide },
];

const About = () => {
  return (
    <article className="about mx-auto max-w-[1120px]">
      <div className="mb-5 flex items-center gap-4">
        <img src="/trackit.svg" width="52" height="52" alt="" />
        <div>
          <div className="flex items-center gap-3">
            <Heading as="h1" size="xlarge">
              About Trackit
            </Heading>
            <Lozenge appearance="neutral">v{version}</Lozenge>
          </div>
          <p className="mt-1 text-muted-foreground">
            Follow your Jira tickets from creation to completion, check why work
            paused and see which returns affect your sprint score.
          </p>
        </div>
      </div>
      <Tabs id="about-sections">
        <SegmentedTabList>
          {topics.map(({ title }) => (
            <Tab key={title}>{title}</Tab>
          ))}
        </SegmentedTabList>
        {topics.map(({ title, Page }) => (
          <TabPanel key={title}>
            <Page />
          </TabPanel>
        ))}
      </Tabs>
    </article>
  );
};

export default About;
