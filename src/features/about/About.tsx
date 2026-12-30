import Heading from "@atlaskit/heading";
import Lozenge from "@atlaskit/lozenge";
import Tabs, { Tab, TabPanel } from "@atlaskit/tabs";
import { SegmentedTabList } from "@/components/SegmentedTabList";
import { version } from "../../../src-tauri/tauri.conf.json";
import { PendingGuide, TimeGuide } from "./Metrics";
import { ModelGuide, PrivacyGuide } from "./Technology";
import { Walkthrough } from "./Walkthrough";
import "./about.css";

const topics = [
  { title: "How it works", Page: Walkthrough },
  { title: "Time & scope", Page: TimeGuide },
  { title: "Pending reasons", Page: PendingGuide },
  { title: "Local AI", Page: ModelGuide },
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
            See where your Jira tickets spend time and what may have prompted
            each return to Pending.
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
