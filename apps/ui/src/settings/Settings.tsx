import { Card, CardHeader, CardTitle } from "../components/keyframery/card";

/** Settings: the only normal window. Opened from the menu. Empty for now. */
export const Settings = () => (
  <Card className="min-h-screen rounded-none text-[12.5px] antialiased [--card-padding:1rem]">
    <CardHeader>
      <CardTitle className="text-[12.5px]">Innstillinger</CardTitle>
    </CardHeader>
  </Card>
);
