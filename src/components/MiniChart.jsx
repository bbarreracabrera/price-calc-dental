// MiniChart.jsx
// Gráfico de ingresos del Dashboard. Vive en su propio chunk para que
// recharts no pese en el bundle inicial (ver UIComponents.jsx / SimpleLineChart).
import { ResponsiveContainer, LineChart, CartesianGrid, XAxis, YAxis, Tooltip, Line } from 'recharts';

export default function MiniChart({ data }) {
    return (
        <ResponsiveContainer width="100%" height={250}>
            <LineChart data={data} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f3f4f6" vertical={false} />
                <XAxis dataKey="name" stroke="#9ca3af" fontSize={11} tickLine={false} axisLine={false} fontWeight="600" />
                <YAxis stroke="#9ca3af" fontSize={11} tickLine={false} axisLine={false} tickFormatter={(value) => `$${value/1000}k`} fontWeight="600" />
                <Tooltip
                    contentStyle={{ backgroundColor: '#ffffff', border: '1px solid #f3f4f6', borderRadius: '16px', fontSize: '13px', fontWeight: 'bold', boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1)' }}
                    itemStyle={{ color: '#9CA3AF' }}
                />
                <Line
                    type="monotone"
                    dataKey="ingresos"
                    stroke="#46523C"
                    strokeWidth={4}
                    dot={{ r: 4, fill: '#ffffff', stroke: '#9CA3AF', strokeWidth: 2 }}
                    activeDot={{ r: 7, fill: '#9CA3AF', stroke: '#ffffff', strokeWidth: 3, boxShadow: '0 0 10px rgba(156,163,175,0.5)' }}
                />
            </LineChart>
        </ResponsiveContainer>
    );
}
